import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';

// This function deliberately has no imports from server/, signer packages, or .env.
const snapshot = resolve(process.cwd(), 'demo/snapshot');
const rest = 'https://api-testnet.qore.host';
const readOnlyError = 'Public demo is read-only. Clone the repo and run locally to send real testnet transactions — see README.';
const addresses = [
  { persona: 'Lab', address: 'qor1uekhgvh5v6xypcmglm5pyzdcp30gz8erwscmd5', evm: '0xE66d7432f4668C40E368FEE81209b80C5E811F23' },
  { persona: 'DoctorA', address: 'qor10reupcclglrjkmj73gn7gzdtqutfle8nypw6c0', evm: '0x78F3c0e31f47C72B6e5E8A27e409AB07169fe4F3' },
  { persona: 'DoctorB', address: 'qor10eapu9e8ax4ptf065mewdyq252yw3yyrte5e4r', evm: '0x7e7A1e1727E9AA15a5FAa6F2e6900Aa288e89083' },
  { persona: 'Patient', address: 'qor1kmke0507336crd2rle49v2zu07daxtl8tnplnv', evm: '0xb6ED97D1Fe8c7581b543Fe6a56285C7F9bd32fe7' },
];
const addressPattern = /^qor1[023456789acdefghjklmnpqrstuvwxyz]{38}$/;
const idPattern = /^[a-zA-Z0-9_-]{1,80}$/;
const hashPattern = /^[a-fA-F0-9]{64}$/;

function json(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function file(name: string): Promise<unknown> {
  return JSON.parse(await readFile(resolve(snapshot, name), 'utf8'));
}

async function upstream(path: string): Promise<{ status: number; body: any }> {
  const response = await fetch(`${rest}${path}`, { signal: AbortSignal.timeout(15000) });
  return { status: response.status, body: await response.json() };
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method === 'OPTIONS') { res.writeHead(204, { Allow: 'GET, HEAD, OPTIONS' }); res.end(); return; }
  if (req.method !== 'GET' && req.method !== 'HEAD') { json(res, 403, { error: readOnlyError }); return; }
  const path = new URL(req.url ?? '/', 'http://localhost').pathname.replace(/^\/api\/?/, '/');
  try {
    if (path === '/personas') { json(res, 200, addresses); return; }
    if (path === '/timeline') { json(res, 200, await file('timeline.json')); return; }
    if (path === '/blobs') {
      const names = (await readdir(snapshot)).filter(name => name.endsWith('.json') && idPattern.test(name.slice(0, -5)) && name !== 'timeline.json' && !name.startsWith('card-')).sort();
      json(res, 200, await Promise.all(names.map(async name => ({ id: name.slice(0, -5), ...await file(name) as object })))); return;
    }
    const blob = /^\/blobs\/([^/]+)$/.exec(path);
    if (blob) {
      if (!idPattern.test(blob[1]) || blob[1].startsWith('blood_4298d24a')) { json(res, 404, { error: 'Not found' }); return; }
      json(res, 200, await file(`${blob[1]}.json`)); return;
    }
    const card = /^\/cards\/([^/]+)$/.exec(path);
    if (card) {
      if (!addressPattern.test(card[1])) { json(res, 400, { error: 'Invalid address' }); return; }
      json(res, 200, await file(`card-${card[1]}.json`)); return;
    }
    const kem = /^\/kem\/([^/]+)$/.exec(path);
    if (kem) {
      if (!addressPattern.test(kem[1])) { json(res, 400, { error: 'Invalid address' }); return; }
      const { status, body } = await upstream(`/qorechain/pqc/v1/kem/${kem[1]}`);
      if (status >= 400 && status !== 404) { json(res, status, body); return; }
      json(res, 200, { registered: body.found === true, address: kem[1], algorithmId: body.key?.algorithm_id !== undefined ? Number(body.key.algorithm_id) : undefined, publicKey: body.key?.public_key }); return;
    }
    const pqc = /^\/pqc-key\/([^/]+)$/.exec(path);
    if (pqc) {
      if (!addressPattern.test(pqc[1])) { json(res, 400, { error: 'Invalid address' }); return; }
      const { status, body } = await upstream(`/qorechain/pqc/v1/account/${pqc[1]}`);
      if (status >= 400 && status !== 404) { json(res, status, body); return; }
      json(res, 200, { registered: body.found === true && !!body.account?.public_key, publicKey: body.account?.public_key || undefined }); return;
    }
    const tx = /^\/tx\/([^/]+)$/.exec(path);
    if (tx) {
      if (!hashPattern.test(tx[1])) { json(res, 400, { error: 'Invalid transaction hash' }); return; }
      const { status, body } = await upstream(`/cosmos/tx/v1beta1/txs/${tx[1]}`);
      json(res, status, body); return;
    }
    json(res, 404, { error: 'Not found' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') { json(res, 404, { error: 'Not found' }); return; }
    json(res, 502, { error: `Demo data unavailable: ${error instanceof Error ? error.message : String(error)}` });
  }
}
