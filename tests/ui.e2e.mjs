import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';

// Run from the repository root. The persistent profile keeps browser-only seal
// seeds intact if a failed step must be resumed; it is never committed.
const root = process.cwd();
const shots = resolve(root, 'tests/shots');
const profile = resolve(root, 'tests/.chrome-profile');
const statePath = resolve(root, 'tests/.ui-e2e-state.json');
const base = 'http://localhost:5173';
const personas = { Patient: 'Lan', DoctorA: 'Dr. Minh', DoctorB: 'Dr. Khoa', Lab: 'Diag Lab' };
const report = [];
const state = await readFile(statePath, 'utf8').then(JSON.parse).catch(() => ({ done: {}, tx: {} }));
await mkdir(shots, { recursive: true });

let context;
try {
  context = await chromium.launchPersistentContext(profile, {
    channel: 'chrome', headless: true, viewport: { width: 1440, height: 1050 },
  });
} catch (error) {
  console.error(`Chrome could not start before any UI step or transaction: ${error.message}`);
  process.exit(1);
}
context.setDefaultTimeout(30_000);
const page = context.pages()[0] ?? await context.newPage();
const receipts = [];
page.on('response', async response => {
  if (!/\/api\/(register-kem|anchor)$/.test(response.url()) || response.request().method() !== 'POST') return;
  try {
    const body = await response.json();
    if (body.txHash) receipts.push({ endpoint: new URL(response.url()).pathname, txHash: body.txHash });
  } catch { /* A failed request is reported by the UI and step assertion. */ }
});

async function save() { await writeFile(statePath, JSON.stringify(state, null, 2)); }
async function timeline() {
  const response = await page.request.get(`${base}/api/timeline`);
  assert.equal(response.status(), 200, 'timeline endpoint must respond');
  return response.json();
}
async function waitUntil(check, label, timeoutMs = 120_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const value = await check();
    if (value) return value;
    const error = page.locator('.toast.error');
    if (await error.isVisible()) throw new Error(`${label}: ${await error.innerText()}`);
    await page.waitForTimeout(400);
  }
  throw new Error(`Timed out waiting for ${label}`);
}
async function choose(id) {
  await page.locator('.persona-card', { hasText: personas[id] }).click();
  await waitUntil(async () => (await page.locator('.identity-panel h2').textContent()) === `${personas[id]}'s workspace`, `${id} workspace`);
  await waitUntil(async () => {
    const value = await page.locator('.key-row strong').textContent();
    return value && !value.includes('Checking registry') ? value : null;
  }, `${id} key status`, 60_000);
}
async function shot(name) { await page.screenshot({ path: resolve(shots, `${name}.png`), fullPage: true }); }
async function step(name, work) {
  if (state.done[name]) { report.push(`${name}: PASS (resumed)`); return; }
  try {
    await work();
    await shot(name);
    state.done[name] = true;
    await save();
    report.push(`${name}: PASS`);
    console.log(`${name}: PASS`);
  } catch (error) {
    await shot(`${name}-failure`).catch(() => undefined);
    report.push(`${name}: FAIL — ${error.message}`);
    throw error;
  }
}
async function register(id, name) {
  if (state.done[name]) {
    await choose(id);
    await page.waitForTimeout(3000); // avoid stale card badge from the previous persona
    if (!await page.locator('.card-ready').isVisible()) {
      await page.getByRole('button', { name: 'Register my encryption key' }).click();
      await page.locator('.card-ready').waitFor({ timeout: 180_000 });
    }
    report.push(`${name}: PASS (recipient card checked)`);
    return;
  }
  await step(name, async () => {
    await choose(id);
    const status = page.locator('.key-row strong');
    await page.waitForTimeout(3000); // let the registry check for THIS persona settle (avoid stale status)
    if ((await status.textContent())?.includes('Encryption key registered') && await page.locator('.card-ready').isVisible()) return;
    await page.getByRole('button', { name: 'Register my encryption key' }).click();
    await waitUntil(async () => (await status.textContent())?.includes('Encryption key registered'), `${id} key registration`, 180_000);
    await page.locator('.card-ready').waitFor();
    const tx = receipts.at(-1);
    if (tx?.endpoint === '/api/register-kem') state.tx[name] = tx.txHash;
  });
}
function card() { return page.locator('.record-card').filter({ has: page.locator('code', { hasText: state.recordId?.slice(0, 12) ?? '__none__' }) }); }
async function openedPlaintext() {
  await waitUntil(async () => await page.locator('.opened-panel .result-sheet').isVisible(), 'rendered plaintext');
  await page.locator('.result-sheet').getByText('Hemoglobin').waitFor();
  await page.locator('.result-sheet').getByText('13.4 g/dL').waitFor();
  assert.equal(await page.locator('.opened-panel.denied').count(), 0);
}

try {
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.locator('.persona-card').first().waitFor();
  await register('Patient', '01-patient-key');
  await register('DoctorA', '02-minh-key');
  await register('DoctorB', '03-khoa-key');

  await step('03-key-substitution-refused', async () => {
    await choose('Lab');
    await page.getByLabel('Simulate key substitution attack').check();
    await page.getByRole('button', { name: /Seal & add record/ }).click();
    await page.locator('.toast.error').getByText(/Recipient verification refused/).waitFor();
    assert.equal(await page.locator('.verified-badge').count(), 0);
    await page.getByLabel('Simulate key substitution attack').uncheck();
  });

  await step('04-lab-seal-add', async () => {
    await choose('Lab');
    const before = new Set((await timeline()).filter(e => e.op === 'add').map(e => e.recordId));
    await page.getByRole('button', { name: /Seal & add record/ }).click();
    const event = await waitUntil(async () => (await timeline()).find(e => e.op === 'add' && !before.has(e.recordId)), 'new add event', 180_000);
    state.recordId = event.recordId;
    state.tx['04-lab-seal-add'] = event.txHash;
    await page.locator('.timeline-event').getByText('Record added').first().waitFor();
    await page.locator('.verified-badge').getByText('Recipient verified: ML-DSA-87 card ✓ · registry key ✓').waitFor();
  });

  await step('05-lan-open', async () => {
    await choose('Patient');
    await card().getByRole('button', { name: /Open/ }).click();
    await openedPlaintext();
  });

  await step('06-lan-share-minh', async () => {
    await choose('Patient');
    await page.getByLabel('Choose record').selectOption(state.recordId);
    await page.getByLabel('Choose doctor').selectOption('DoctorA');
    const before = new Set((await timeline()).filter(e => e.op === 'grant' && e.recordId === state.recordId).map(e => e.txHash));
    await page.getByRole('button', { name: /Share record/ }).click();
    const event = await waitUntil(async () => (await timeline()).find(e => e.op === 'grant' && e.recordId === state.recordId && !before.has(e.txHash)), 'new grant event', 180_000);
    state.tx['06-lan-share-minh'] = event.txHash;
    await card().getByText('Shared: Dr. Minh').waitFor();
  });

  await step('07-minh-open', async () => {
    await choose('DoctorA');
    await card().getByText('SHARED WITH YOU').waitFor();
    await card().getByRole('button', { name: /Open/ }).click();
    await openedPlaintext();
  });

  await step('08-khoa-cannot-decrypt', async () => {
    await choose('DoctorB');
    await card().getByText('NO ACCESS').waitFor();
    await card().getByRole('button', { name: /Open/ }).click();
    await page.locator('.opened-panel.denied').getByText('Cannot decrypt — not a recipient.').waitFor();
    await page.getByText('CIPHERTEXT PREVIEW · NO PLAINTEXT AVAILABLE').waitFor();
    assert.equal(await page.locator('.opened-panel .result-sheet').count(), 0);
  });

  await step('09-lan-revoke-minh', async () => {
    await choose('Patient');
    const before = new Set((await timeline()).filter(e => e.op === 'revoke' && e.recordId === state.recordId).map(e => e.txHash));
    await card().getByRole('button', { name: 'Revoke ×' }).click();
    const event = await waitUntil(async () => (await timeline()).find(e => e.op === 'revoke' && e.recordId === state.recordId && !before.has(e.txHash)), 'new revoke event', 180_000);
    state.tx['09-lan-revoke-minh'] = event.txHash;
    await page.locator('.timeline-event').getByText('Access revoked').first().waitFor();
  });

  await step('10-minh-denied', async () => {
    await choose('DoctorA');
    await card().getByText('REVOKED').waitFor();
    const button = card().getByRole('button', { name: 'Access denied' });
    assert.equal(await button.isDisabled(), true, 'revoked doctor must be denied future reads');
    assert.equal(await page.locator('.opened-panel .result-sheet').count(), 0);
  });

  await step('11-timeline', async () => {
    const events = (await timeline()).filter(e => e.recordId === state.recordId);
    assert.deepEqual(events.map(e => e.op), ['add', 'grant', 'revoke']);
    for (const [op, label] of [['add', 'Record added'], ['grant', 'Access granted'], ['revoke', 'Access revoked']]) {
      const event = events.find(e => e.op === op);
      const row = page.locator('.timeline-event', { hasText: label }).filter({ has: page.locator(`a[href$="${event.txHash}"]`) });
      assert.equal(await row.count(), 1, `${label} must have the matching explorer link`);
      await row.getByRole('button', { name: 'Verify on-chain' }).click();
      await row.locator('.verify-checklist').getByText(/Block \d+/).waitFor();
      assert.equal(await row.locator('.verify-checklist .passed').count(), 4, `${label} on-chain checklist`);
    }
  });
  await step('12-attacker-view', async () => {
    await page.getByRole('button', { name: 'Attacker view' }).click();
    await page.getByText('What a hacker who dumps the server and the chain gets').waitFor();
    await page.getByText("Harvest now, decrypt later? With ML-KEM-1024 there's nothing to decrypt.").waitFor();
    const row = page.locator('.attacker-row').first();
    await row.getByText('On-chain memo:').waitFor();
    await row.getByRole('button', { name: 'Try to decrypt' }).click();
    await row.getByText('Decryption failed — fresh random key is not a recipient.').waitFor();
  });
  console.log('\nUI E2E: PASS');
} catch (error) {
  console.error(`\nUI E2E: FAIL — ${error.message}`);
  process.exitCode = 1;
} finally {
  console.log(report.join('\n'));
  console.log('Transaction hashes:', JSON.stringify(state.tx));
  console.log(`Screenshots: ${shots}`);
  await context.close();
}
