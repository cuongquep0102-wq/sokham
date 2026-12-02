import { config as dotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { deriveUnifiedAccount, type UnifiedAccount } from '@qorechain/sdk';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
dotenv({ path: resolve(root, '.env'), quiet: true });
export const rest = process.env.QORE_REST_URL ?? 'https://api-testnet.qore.host';
export const chainId = process.env.QORE_COSMOS_CHAIN_ID ?? 'qorechain-diana';
export const personas = { Lab: 0, DoctorA: 1, DoctorB: 2, Patient: 3 } as const;
export type Persona = keyof typeof personas;
const accounts = new Map<Persona, Promise<UnifiedAccount>>();
export function personaAccount(persona: Persona): Promise<UnifiedAccount> {
  if (!(persona in personas)) throw new Error('Unknown persona');
  const mnemonic = process.env.DEMO_MNEMONIC;
  if (!mnemonic) throw new Error('DEMO_MNEMONIC is missing from root .env');
  let account = accounts.get(persona);
  if (!account) {
    account = deriveUnifiedAccount(mnemonic, personas[persona]);
    accounts.set(persona, account);
  }
  return account;
}
export function isPersona(value: unknown): value is Persona {
  return typeof value === 'string' && Object.hasOwn(personas, value);
}
export const explorerTx = (hash: string) => `https://explore.qore.network/tx/${hash}?network=testnet`;
