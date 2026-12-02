import { createHash } from 'node:crypto';
import { EthNativeSigner, clearPqcStatusCache, fetchKemKey, fetchPqcStatus, isRegisteredPqcKey, msg, validateKemPublicKey, type UnifiedAccount } from '@qorechain/sdk';
import { signProofOfPossession } from '@qorechain/qoresign';
import { chainId, explorerTx, personaAccount, rest, type Persona } from './config.js';

export type TxReceipt = { txHash: string; explorerUrl: string };
type Sequence = { accountNumber: bigint; sequence: bigint };
const sequences = new Map<Persona, Sequence>();
const tails = new Map<Persona, Promise<unknown>>();
const encoder = new TextEncoder();
const fees = {
  bootstrap: { amount: [{ denom: 'uqor', amount: '1200000' }], gas: '8000000' },
  hybrid: { amount: [{ denom: 'uqor', amount: '1200000' }], gas: '8000000' },
};
export const maxFeeUqor = 1_200_000n;
function queue<T>(persona: Persona, task: () => Promise<T>): Promise<T> {
  const previous = tails.get(persona) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  tails.set(persona, next);
  void next.finally(() => { if (tails.get(persona) === next) tails.delete(persona); }).catch(() => undefined);
  return next;
}
async function json(path: string, init?: RequestInit): Promise<any> {
  const response = await fetch(`${rest}${path}`, init);
  const body = await response.json();
  if (!response.ok) throw new Error(`REST ${response.status}: ${JSON.stringify(body).slice(0, 500)}`);
  return body;
}
async function sequenceOf(persona: Persona, address: string): Promise<Sequence> {
  const cached = sequences.get(persona);
  if (cached) return cached;
  const response = await fetch(`${rest}/cosmos/auth/v1beta1/accounts/${address}`);
  if (response.status === 404) return { accountNumber: 0n, sequence: 0n };
  const body: any = await response.json();
  if (!response.ok) {
    if (body?.code === 5 && /not found/i.test(body?.message ?? '')) return { accountNumber: 0n, sequence: 0n };
    throw new Error(`Account query failed: ${JSON.stringify(body).slice(0, 500)}`);
  }
  const account = body.account?.base_account ?? body.account?.baseAccount ?? body.account;
  if (!account?.account_number && account?.account_number !== '0') throw new Error('Unrecognized account response');
  const value = { accountNumber: BigInt(account.account_number), sequence: BigInt(account.sequence) };
  sequences.set(persona, value);
  return value;
}
const transport = {
  async broadcastTx(tx: Uint8Array) {
    const body = await json('/cosmos/tx/v1beta1/txs', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tx_bytes: Buffer.from(tx).toString('base64'), mode: 'BROADCAST_MODE_SYNC' }),
    });
    const result = body.tx_response;
    if (!result?.txhash) throw new Error(`Missing tx hash: ${JSON.stringify(body).slice(0, 500)}`);
    return { code: Number(result.code ?? 0), transactionHash: result.txhash as string,
      height: Number(result.height ?? 0), rawLog: result.raw_log as string | undefined };
  },
};
async function awaitCommit(hash: string): Promise<void> {
  for (let i = 0; i < 30; i++) {
    const response = await fetch(`${rest}/cosmos/tx/v1beta1/txs/${hash}`);
    if (response.ok) {
      const body: any = await response.json();
      const tx = body.tx_response;
      if (Number(tx?.code ?? 0) !== 0) throw new Error(`Tx ${hash} failed: ${tx?.raw_log}`);
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  throw new Error(`Tx ${hash} was broadcast but not confirmed within 30 seconds`);
}
async function broadcast(persona: Persona, account: UnifiedAccount, messages: any[], memo: string, classical = false): Promise<TxReceipt> {
  const sequence = await sequenceOf(persona, account.cosmos);
  const signer = new EthNativeSigner(account, { rest, signMode: classical ? 'classical' : 'hybrid' });
  try {
    const result = await signer.signAndBroadcast(transport, {
      chainId, ...sequence, messages, memo, fee: classical ? fees.bootstrap : fees.hybrid,
    });
    if (result.code !== 0) throw new Error(`Tx rejected (code ${result.code}): ${result.rawLog ?? ''}`);
    await awaitCommit(result.transactionHash);
    sequences.set(persona, { accountNumber: sequence.accountNumber, sequence: sequence.sequence + 1n });
    return { txHash: result.transactionHash, explorerUrl: explorerTx(result.transactionHash) };
  } catch (error) {
    sequences.delete(persona);
    throw error;
  }
}
async function ensurePqc(persona: Persona, account: UnifiedAccount): Promise<void> {
  const status = await fetchPqcStatus({ rest, address: account.cosmos });
  if (status.registered) {
    if (isRegisteredPqcKey(status, account.pqc.publicKey) !== true) throw new Error(`Registered ML-DSA key differs for ${persona}`);
    return;
  }
  const classicalPublicKey = Uint8Array.from(Buffer.from(account.publicKey.slice(2), 'hex'));
  const registration = msg.pqc.registerPqcKeyV2({
    sender: account.cosmos,
    publicKey: account.pqc.publicKey,
    algorithmId: 1,
    ecdsaPubkey: classicalPublicKey,
    keyType: 'hybrid',
    proofOfPossession: signProofOfPossession({ chainId, account: account.cosmos, pqKey: account.pqc }),
  });
  await broadcast(persona, account, [registration], 'sokham:pqc-bootstrap', true);
  clearPqcStatusCache();
}
export async function submit(persona: Persona, messages: any[], memo = ''): Promise<TxReceipt> {
  return queue(persona, async () => {
    const account = await personaAccount(persona);
    await ensurePqc(persona, account);
    return broadcast(persona, account, messages, memo);
  });
}
export async function registerKem(persona: Persona, publicKey: Uint8Array): Promise<TxReceipt | { alreadyRegistered: true }> {
  validateKemPublicKey(publicKey);
  return queue(persona, async () => {
    const account = await personaAccount(persona);
    const current = await fetchKemKey({ rest, address: account.cosmos });
    if (current.found && Buffer.from(current.key!.publicKey).equals(Buffer.from(publicKey))) return { alreadyRegistered: true };
    await ensurePqc(persona, account);
    return broadcast(persona, account, [msg.pqc.registerKemKey({ sender: account.cosmos, publicKey })], 'sokham:register-kem');
  });
}
export async function anchor(persona: Persona, op: 'add' | 'grant' | 'revoke', recordId: string, to: string | undefined, hash: string): Promise<TxReceipt> {
  const account = await personaAccount(persona);
  const memo = `sokham:${op}:${recordId}:${to ?? ''}:${hash.slice(0, 16)}`;
  if (encoder.encode(memo).length > 256) throw new Error('Anchor memo exceeds 256 bytes');
  return submit(persona, [msg.bank.send({ fromAddress: account.cosmos, toAddress: account.cosmos,
    amount: [{ denom: 'uqor', amount: '1' }] })], memo);
}
export async function balance(address: string): Promise<bigint> {
  const body = await json(`/cosmos/bank/v1beta1/balances/${address}`);
  return BigInt(body.balances?.find((coin: any) => coin.denom === 'uqor')?.amount ?? '0');
}
export async function status(persona: Persona) {
  const account = await personaAccount(persona);
  const [uqor, pq, kem] = await Promise.all([
    balance(account.cosmos), fetchPqcStatus({ rest, address: account.cosmos }), fetchKemKey({ rest, address: account.cosmos }),
  ]);
  return { persona, address: account.cosmos, evm: account.evm, uqor: uqor.toString(),
    pqcRegistered: pq.registered && isRegisteredPqcKey(pq, account.pqc.publicKey) === true, kemRegistered: kem.found };
}
export function sha256(bytes: Uint8Array): string { return createHash('sha256').update(bytes).digest('hex'); }
export async function sendQor(from: Persona, toAddress: string, amountUqor: bigint, memo = ''): Promise<TxReceipt> {
  const account = await personaAccount(from);
  return submit(from, [msg.bank.send({ fromAddress: account.cosmos, toAddress, amount: [{ denom: 'uqor', amount: amountUqor.toString() }] })], memo);
}
