import type { RecipientCard, SealKeyPair, SealRecipient } from '@qorechain/qoreseal';
export type Persona = 'Lab' | 'Patient' | 'DoctorA' | 'DoctorB';
const chainId = 'qorechain-diana', purpose = 'sokham-record';
export const fromBase64 = (value: string): Uint8Array => Uint8Array.from(atob(value), char => char.charCodeAt(0));
export function toBase64(bytes: Uint8Array): string { let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary); }
export async function getSealKeys(persona: Persona): Promise<SealKeyPair> {
  const { generateSealKeys, sealKeysFromSeed } = await import('@qorechain/qoreseal');
  const name = `sokham.seal.seed.v1.${persona}`;
  const saved = localStorage.getItem(name);
  if (saved) return sealKeysFromSeed(fromBase64(saved));
  const keys = generateSealKeys(); localStorage.setItem(name, toBase64(keys.seed)); return keys;
}
export async function verifiedRecipient(card: RecipientCard, address: string, mlkem: string, pq: string): Promise<SealRecipient> {
  const { verifyRecipientCard } = await import('@qorechain/qoreseal');
  return verifyRecipientCard({ card, chainId, address, mlkemPublicKey: fromBase64(mlkem), pqPublicKey: fromBase64(pq) });
}
export async function sealFor(plaintext: string, recipient: SealRecipient): Promise<string> {
  const { seal, envelopeToText } = await import('@qorechain/qoreseal');
  return envelopeToText(seal({ chainId, purpose, mode: 'hybrid', recipients: [recipient], plaintext: new TextEncoder().encode(plaintext) }));
}
export async function envelopeHash(envelope: string): Promise<string> {
  const { envelopeFromText } = await import('@qorechain/qoreseal');
  const bytes = envelopeFromText(envelope);
  const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
export async function tryAttackerOpen(envelope: string): Promise<boolean> {
  const { generateSealKeys, open, envelopeFromText } = await import('@qorechain/qoreseal');
  try { open({ chainId, purpose, envelope: envelopeFromText(envelope), keys: generateSealKeys() }); return true; }
  catch { return false; }
}
export async function openFor(envelope: string, persona: Persona): Promise<string> {
  const { open, envelopeFromText } = await import('@qorechain/qoreseal');
  return new TextDecoder().decode(open({ chainId, purpose, envelope: envelopeFromText(envelope), keys: await getSealKeys(persona) }));
}
