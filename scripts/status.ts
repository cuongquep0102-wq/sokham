import { status } from '../server/src/chain.js';
import { personas } from '../server/src/config.js';
for (const persona of Object.keys(personas) as (keyof typeof personas)[]) {
  const row = await status(persona);
  console.log(`${row.persona.padEnd(8)} ${row.address} ${row.uqor} uqor  PQC: ${row.pqcRegistered ? 'yes' : 'no'}  KEM: ${row.kemRegistered ? 'yes' : 'no'}`);
}
