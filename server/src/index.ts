import express from 'express';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { envelopeFromText, parseEnvelope, signRecipientCard, validateX25519PublicKey, verifyRecipientCard } from '@qorechain/qoreseal';
import { fetchKemKey } from '@qorechain/sdk';
import { fetchPqKeyStatus } from '@qorechain/qoresign/network';
import { anchor, registerKem, sha256 } from './chain.js';
import { chainId, isPersona, personaAccount, rest, root, type Persona } from './config.js';

const app = express();
const data = resolve(root, 'server/data');
const timelinePath = resolve(data, 'timeline.json');
const idPattern = /^[a-zA-Z0-9_-]{1,80}$/;
const hashPattern = /^[a-fA-F0-9]{64}$/;
const addressPattern = /^qor1[023456789acdefghjklmnpqrstuvwxyz]{38}$/;
function publicBytes(value: unknown, length: number): Uint8Array {
  if (typeof value !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error('Invalid base64 public key');
  const bytes = Uint8Array.from(Buffer.from(value, 'base64'));
  if (bytes.length !== length) throw new Error(`Expected ${length}-byte public key`);
  return bytes;
}
app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return res.status(403).json({ error: 'Local browser origin required' });
  if (origin) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
async function timeline(): Promise<any[]> {
  try { return JSON.parse(await readFile(timelinePath, 'utf8')); }
  catch (error: any) { if (error.code === 'ENOENT') return []; throw error; }
}
async function appendEvent(event: object) {
  const entries = await timeline();
  entries.push(event);
  await mkdir(data, { recursive: true });
  await writeFile(timelinePath, JSON.stringify(entries, null, 2));
}
app.post('/api/register-kem', async (req, res, next) => {
  try {
    const { persona, mlkemPublicKey } = req.body;
    if (!isPersona(persona) || typeof mlkemPublicKey !== 'string') return res.status(400).json({ error: 'Expected persona and base64 mlkemPublicKey' });
    const bytes = Uint8Array.from(Buffer.from(mlkemPublicKey, 'base64'));
    const receipt = await registerKem(persona, bytes);
    res.json(receipt);
  } catch (error) { next(error); }
});
app.post('/api/recipient-card', async (req, res, next) => {
  try {
    const { persona, x25519PublicKey, mlkemPublicKey } = req.body;
    if (!isPersona(persona)) return res.status(400).json({ error: 'Invalid persona' });
    const x = publicBytes(x25519PublicKey, 32);
    const kem = publicBytes(mlkemPublicKey, 1568);
    validateX25519PublicKey(x);
    const account = await personaAccount(persona);
    const [registeredKem, pq] = await Promise.all([
      fetchKemKey({ rest, address: account.cosmos }),
      fetchPqKeyStatus({ rest, address: account.cosmos }),
    ]);
    if (!registeredKem.found || !registeredKem.key || !Buffer.from(registeredKem.key.publicKey).equals(Buffer.from(kem)))
      return res.status(409).json({ error: 'ML-KEM key differs from the on-chain registry' });
    if (!pq.registered || !pq.publicKey || !Buffer.from(pq.publicKey).equals(Buffer.from(account.pqc.publicKey)))
      return res.status(409).json({ error: 'ML-DSA key differs from the on-chain account' });
    // QoreSeal signs only these public fields; the browser's seal seed never crosses this API.
    const card = signRecipientCard({ chainId, address: account.cosmos,
      keys: { mlkemPublicKey: kem, x25519PublicKey: x },
      classicalKey: { type: 'eth_secp256k1', privateKey: Uint8Array.from(Buffer.from(account.privateKey.slice(2), 'hex')),
        publicKey: Uint8Array.from(Buffer.from(account.publicKey.slice(2), 'hex')) }, pqKey: account.pqc });
    verifyRecipientCard({ card, chainId, address: account.cosmos, pqPublicKey: pq.publicKey, mlkemPublicKey: registeredKem.key.publicKey });
    await mkdir(data, { recursive: true });
    await writeFile(resolve(data, `card-${account.cosmos}.json`), JSON.stringify(card));
    res.json(card);
  } catch (error) { next(error); }
});
app.get('/api/cards/:address', async (req, res, next) => {
  try {
    if (!addressPattern.test(req.params.address)) return res.status(400).json({ error: 'Invalid address' });
    res.type('json').send(await readFile(resolve(data, `card-${req.params.address}.json`), 'utf8'));
  } catch (error: any) { if (error.code === 'ENOENT') return res.sendStatus(404); next(error); }
});
app.get('/api/pqc-key/:address', async (req, res, next) => {
  try {
    if (!addressPattern.test(req.params.address)) return res.status(400).json({ error: 'Invalid address' });
    const pq = await fetchPqKeyStatus({ rest, address: req.params.address });
    res.json({ registered: pq.registered, publicKey: pq.publicKey ? Buffer.from(pq.publicKey).toString('base64') : undefined });
  } catch (error) { next(error); }
});
app.get('/api/tx/:hash', async (req, res, next) => {
  try {
    if (!hashPattern.test(req.params.hash)) return res.status(400).json({ error: 'Invalid transaction hash' });
    const response = await fetch(`${rest}/cosmos/tx/v1beta1/txs/${req.params.hash}`);
    const body = await response.json();
    res.status(response.status).json(body);
  } catch (error) { next(error); }
});
app.post('/api/anchor', async (req, res, next) => {
  try {
    const { persona, op, recordId, to, hash } = req.body;
    if (!isPersona(persona) || !['add', 'grant', 'revoke'].includes(op) || !idPattern.test(recordId ?? '') ||
        !hashPattern.test(hash ?? '') || (to !== undefined && (typeof to !== 'string' || !/^qor1[023456789acdefghjklmnpqrstuvwxyz]{38}$/.test(to))))
      return res.status(400).json({ error: 'Invalid anchor fields' });
    if (op === 'add' && persona !== 'Lab' || op !== 'add' && persona !== 'Patient') return res.status(400).json({ error: 'Wrong persona for operation' });
    if (op !== 'add' && !to) return res.status(400).json({ error: 'Recipient required' });
    const receipt = await anchor(persona, op, recordId, to, hash.toLowerCase());
    await appendEvent({ persona, op, recordId, to, hash: hash.toLowerCase(), ...receipt, at: new Date().toISOString() });
    res.json(receipt);
  } catch (error) { next(error); }
});
app.post('/api/blobs/:id', async (req, res, next) => {
  try {
    if (!idPattern.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const { envelope } = req.body;
    if (typeof envelope !== 'string' || !envelope.startsWith('qoreseal:')) return res.status(400).json({ error: 'Expected serialized QoreSeal envelope' });
    const bytes = envelopeFromText(envelope);
    parseEnvelope(bytes);
    await mkdir(data, { recursive: true });
    await writeFile(resolve(data, `${req.params.id}.json`), JSON.stringify({ envelope }));
    res.json({ id: req.params.id, hash: sha256(bytes) });
  } catch (error) { next(error); }
});
app.get('/api/blobs', async (_req, res, next) => {
  try {
    const names = await readdir(data).catch((error: any) => { if (error.code === 'ENOENT') return []; throw error; });
    const blobs = await Promise.all(names.filter(name => name.endsWith('.json') && idPattern.test(name.slice(0, -5)) && name !== 'timeline.json' && !name.startsWith('card-'))
      .map(async name => ({ id: name.slice(0, -5), ...JSON.parse(await readFile(resolve(data, name), 'utf8')) })));
    res.json(blobs);
  } catch (error) { next(error); }
});
app.get('/api/blobs/:id', async (req, res, next) => {
  try {
    if (!idPattern.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    res.type('json').send(await readFile(resolve(data, `${req.params.id}.json`), 'utf8'));
  } catch (error: any) { if (error.code === 'ENOENT') return res.sendStatus(404); next(error); }
});
app.get('/api/kem/:address', async (req, res, next) => {
  try {
    const address = req.params.address;
    if (!/^qor1[023456789acdefghjklmnpqrstuvwxyz]{38}$/.test(address)) return res.status(400).json({ error: 'Invalid address' });
    const key = await fetchKemKey({ rest, address });
    res.json({ registered: key.found, address, algorithmId: key.key?.algorithmId,
      publicKey: key.key ? Buffer.from(key.key.publicKey).toString('base64') : undefined });
  } catch (error) { next(error); }
});
app.get('/api/timeline', async (_req, res, next) => { try { res.json(await timeline()); } catch (error) { next(error); } });
app.get('/api/personas', async (_req, res, next) => {
  try {
    const entries = await Promise.all((['Lab', 'DoctorA', 'DoctorB', 'Patient'] as Persona[]).map(async persona => {
      const account = await personaAccount(persona); return { persona, address: account.cosmos, evm: account.evm };
    }));
    res.json(entries);
  } catch (error) { next(error); }
});
app.use((error: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(error.message);
  res.status(500).json({ error: error.message });
});
const port = Number(process.env.PORT ?? 8787);
app.listen(port, '127.0.0.1', () => console.log(`SoKham signer listening on http://127.0.0.1:${port}`));
