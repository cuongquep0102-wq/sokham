import { balance, maxFeeUqor, sendQor } from '../server/src/chain.js';
import { personaAccount, explorerTx } from '../server/src/config.js';
const lab = await personaAccount('Lab');
const recipientNames = ['DoctorA', 'DoctorB', 'Patient'] as const;
const amount = 6_000_000n; // covers bootstrap + KEM + several anchors at the 1.2 QOR max fee
const required = 3n * amount + 5n * maxFeeUqor;
const available = await balance(lab.cosmos);
if (available < required) throw new Error(`Lab needs at least ${required} uqor (${Number(required)/1e6} QOR); has ${available} uqor. Fund ${lab.cosmos}`);
for (const persona of recipientNames) {
  const recipient = await personaAccount(persona);
  console.log(`Sending ${Number(amount)/1e6} QOR to ${persona} ${recipient.cosmos}`);
  const tx = await sendQor('Lab', recipient.cosmos, amount, `sokham:fund:${persona}`);
  console.log(`${tx.txHash} ${explorerTx(tx.txHash)}`);
}
