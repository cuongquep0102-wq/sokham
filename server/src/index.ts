import express from 'express';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { envelopeFromText, parseEnvelope } from '@qorechain/qoreseal';
import { fetchKemKey } from '@qorechain/sdk';
import { anchor, registerKem, sha256 } from './chain.js';
import { isPersona, personaAccount, rest, root, type Persona } from './config.js';

const app = express();
const data = resolve(root, 'server/data');
const timelinePath = resolve(data, 'timeline.json');
const idPattern = /^[a-zA-Z0-9_-]{1,80}$/;
const hashPattern = /^[a-fA-F0-9]{64}$/;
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
