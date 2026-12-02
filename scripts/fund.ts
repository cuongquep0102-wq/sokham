import { balance, maxFeeUqor, sendQor } from '../server/src/chain.js';
import { personaAccount, explorerTx } from '../server/src/config.js';
const lab = await personaAccount('Lab');
const recipientNames = ['DoctorA', 'DoctorB', 'Patient'] as const;
// Top up each persona to a target balance (1.2 QOR max fee per tx).
const targets: Record<string, bigint> = { DoctorA: 5_000_000n, DoctorB: 5_000_000n, Patient: 10_000_000n };
const recipients = await Promise.all(recipientNames.map(async persona => ({
  persona,
  account: await personaAccount(persona),
})));
const unfunded = [];
for (const recipient of recipients) {
  const current = await balance(recipient.account.cosmos);
  const target = targets[recipient.persona];
  if (current >= target) {
    console.log(`${recipient.persona} already has ${current} uqor; skipping`);
  } else {
    unfunded.push({ ...recipient, amount: target - current });
  }
}
if (unfunded.length === 0) {
  console.log('All demo accounts are funded; no transaction sent');
  process.exit(0);
}
const required = unfunded.reduce((sum, r) => sum + r.amount, 0n) + BigInt(unfunded.length + 2) * maxFeeUqor;
const available = await balance(lab.cosmos);
if (available < required) throw new Error(`Lab needs at least ${required} uqor (${Number(required)/1e6} QOR); has ${available} uqor. Fund ${lab.cosmos}`);
for (const { persona, account, amount } of unfunded) {
  console.log(`Sending ${Number(amount)/1e6} QOR to ${persona} ${account.cosmos}`);
  const tx = await sendQor('Lab', account.cosmos, amount, `sokham:fund:${persona}`);
  console.log(`${tx.txHash} ${explorerTx(tx.txHash)}`);
}
