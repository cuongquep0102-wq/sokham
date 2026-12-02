import type { SealKeyPair } from '@qorechain/qoreseal';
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
export async function sealFor(plaintext: string, publicKeyBase64: string): Promise<string> {
  const { seal, envelopeToText, validateMlkemPublicKey } = await import('@qorechain/qoreseal');
  const mlkemPublicKey = fromBase64(publicKeyBase64); validateMlkemPublicKey(mlkemPublicKey);
  return envelopeToText(seal({ chainId, purpose, mode: 'mlkem', recipients: [{ mlkemPublicKey }], plaintext: new TextEncoder().encode(plaintext) }));
}
export async function openFor(envelope: string, persona: Persona): Promise<string> {
  const { open, envelopeFromText } = await import('@qorechain/qoreseal');
  return new TextDecoder().decode(open({ chainId, purpose, envelope: envelopeFromText(envelope), keys: await getSealKeys(persona) }));
}
