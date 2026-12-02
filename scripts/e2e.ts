import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { generateSealKeys, seal, open, envelopeToText, envelopeFromText } from '../server/src/client-crypto.js';
import { chainId, explorerTx, personaAccount, type Persona } from '../server/src/config.js';
import '../server/src/index.js';
const base = `http://127.0.0.1:${process.env.PORT ?? 8787}`;
const text = new TextEncoder();
const personas = ['Patient', 'DoctorA', 'DoctorB'] as const;
const keys = { Patient: generateSealKeys(), DoctorA: generateSealKeys(), DoctorB: generateSealKeys() };
async function api(path: string, body?: object): Promise<any> {
  const response = await fetch(base + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const value = await response.json();
  if (!response.ok) throw new Error(`${path}: ${JSON.stringify(value)}`);
  return value;
}
async function registryKey(persona: Persona): Promise<Uint8Array> {
  const address = (await personaAccount(persona)).cosmos;
  const entry = await api(`/api/kem/${address}`);
  if (!entry.registered || entry.algorithmId !== 2) throw new Error(`${persona} ML-KEM-1024 key missing from chain`);
  return Uint8Array.from(Buffer.from(entry.publicKey, 'base64'));
}
function printTx(op: string, tx: any) { console.log(`${op}: ${tx.txHash} ${explorerTx(tx.txHash)}`); }
async function main() {
  await new Promise(resolve => setTimeout(resolve, 300));
  for (const persona of personas) {
    const tx = await api('/api/register-kem', { persona, mlkemPublicKey: Buffer.from(keys[persona].mlkemPublicKey).toString('base64') });
    if (tx.txHash) printTx(`${persona} KEM`, tx);
  }
  const recordId = `blood_${randomUUID().slice(0, 8)}`;
  const sample = text.encode(JSON.stringify({ recordId, test: 'blood', hemoglobin: 13.4, unit: 'g/dL' }));
  const toPatient = seal({ chainId, purpose: 'sokham-record', mode: 'mlkem', recipients: [{ mlkemPublicKey: await registryKey('Patient') }], plaintext: sample });
  const stored = await api(`/api/blobs/${recordId}`, { envelope: envelopeToText(toPatient) });
  const add = await api('/api/anchor', { persona: 'Lab', op: 'add', recordId, hash: stored.hash }); printTx('add', add);
  const patientBlob = await api(`/api/blobs/${recordId}`);
  const opened = open({ chainId, purpose: 'sokham-record', envelope: envelopeFromText(patientBlob.envelope), keys: keys.Patient });
  assert.deepEqual(opened, sample);
  const doctorAddress = (await personaAccount('DoctorA')).cosmos;
  const toDoctor = seal({ chainId, purpose: 'sokham-record', mode: 'mlkem', recipients: [{ mlkemPublicKey: await registryKey('DoctorA') }], plaintext: opened });
  const shared = await api(`/api/blobs/${recordId}_DoctorA`, { envelope: envelopeToText(toDoctor) });
  const grant = await api('/api/anchor', { persona: 'Patient', op: 'grant', recordId, to: doctorAddress, hash: shared.hash }); printTx('grant', grant);
  const doctorBlob = await api(`/api/blobs/${recordId}_DoctorA`);
  const doctorEnvelope = envelopeFromText(doctorBlob.envelope);
  assert.deepEqual(open({ chainId, purpose: 'sokham-record', envelope: doctorEnvelope, keys: keys.DoctorA }), sample);
  assert.throws(() => open({ chainId, purpose: 'sokham-record', envelope: doctorEnvelope, keys: keys.DoctorB }));
  console.log('Doctor A opens OK; Doctor B open fails');
  const revoke = await api('/api/anchor', { persona: 'Patient', op: 'revoke', recordId, to: doctorAddress, hash: shared.hash }); printTx('revoke', revoke);
  console.log(`E2E passed: ${recordId}`);
}
main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });
