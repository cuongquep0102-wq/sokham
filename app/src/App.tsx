import { useCallback, useEffect, useMemo, useState } from 'react';
import type { RecipientCard, SealRecipient } from '@qorechain/qoreseal';
import { envelopeHash, getSealKeys, openFor, sealFor, toBase64, tryAttackerOpen, verifiedRecipient, type Persona } from './crypto';
import './style.css';

type Account = { persona: Persona; address: string };
type Kem = { registered: boolean; publicKey?: string };
type Pqc = { registered: boolean; publicKey?: string };
type Event = { persona: Persona; op: 'add' | 'grant' | 'revoke'; recordId: string; to?: string; hash: string; txHash: string; explorerUrl?: string; at: string };
type Tx = { tx?: { body?: { memo?: string; extension_options?: { '@type'?: string; type_url?: string }[]; extensionOptions?: { typeUrl?: string }[] } }; tx_response?: { code?: number; height?: string } };
type Check = { label: string; ok: boolean };
type Receipt = { txHash?: string; explorerUrl?: string; alreadyRegistered?: boolean };
const PUBLIC_DEMO = import.meta.env.VITE_PUBLIC_DEMO === '1';
const PEOPLE: { id: Persona; name: string; role: string; avatar: string; color: string; address: string }[] = [
  { id: 'Lab', name: 'Diag Lab', role: 'Laboratory', avatar: 'DL', color: 'mint', address: 'qor1uekhgvh5v6xypcmglm5pyzdcp30gz8erwscmd5' },
  { id: 'Patient', name: 'Lan', role: 'Patient', avatar: 'LN', color: 'rose', address: 'qor1kmke0507336crd2rle49v2zu07daxtl8tnplnv' },
  { id: 'DoctorA', name: 'Dr. Minh', role: 'Physician', avatar: 'M', color: 'blue', address: 'qor10reupcclglrjkmj73gn7gzdtqutfle8nypw6c0' },
  { id: 'DoctorB', name: 'Dr. Khoa', role: 'Physician · access test', avatar: 'K', color: 'amber', address: 'qor10eapu9e8ax4ptf065mewdyq252yw3yyrte5e4r' },
];
const SAMPLE = { kind: 'blood-test', patient: 'Lan Nguyen', collectedAt: '2026-12-02', panel: [
  { test: 'Hemoglobin', result: '13.4 g/dL', reference: '12.0–15.5 g/dL' },
  { test: 'White blood cells', result: '6.8 × 10⁹/L', reference: '4.0–11.0 × 10⁹/L' },
  { test: 'Platelets', result: '248 × 10⁹/L', reference: '150–450 × 10⁹/L' },
  { test: 'LDL cholesterol', result: '142 mg/dL', reference: '< 100 mg/dL', flag: 'High' },
], notes: 'Routine health screening. Discuss elevated LDL at next visit.' };
async function api<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(`/api${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? `Request failed (${response.status})`);
  return data as T;
}
const nameOf = (id: Persona) => PEOPLE.find(p => p.id === id)?.name ?? id;
const short = (s: string, n = 12) => s.length > n + 8 ? `${s.slice(0, n)}…${s.slice(-8)}` : s;
const date = (s: string) => new Date(s).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const shareId = (id: string, doctor: Persona) => `${id}_${doctor}`;
function access(events: Event[], id: string, address: string): 'granted' | 'revoked' | 'none' {
  const changes = events.filter(e => e.recordId === id && e.to === address && e.op !== 'add');
  return changes.at(-1)?.op === 'grant' ? 'granted' : changes.length ? 'revoked' : 'none';
}
function Content({ raw }: { raw: string }) {
  let parsed: unknown; try { parsed = JSON.parse(raw); } catch { return <pre className="document-pre">{raw}</pre>; }
  if (typeof parsed === 'object' && parsed !== null && 'kind' in parsed && parsed.kind === 'blood-test' && 'panel' in parsed && Array.isArray(parsed.panel)) {
    const data = parsed as typeof SAMPLE;
    return <div className="result-sheet"><div className="sheet-head"><span>DIAG LAB · LABORATORY REPORT</span><span>{data.collectedAt}</span></div><h3>{data.patient}</h3><p>Complete blood count & lipid screening</p><div className="table-wrap"><table><thead><tr><th>Test</th><th>Result</th><th>Reference</th></tr></thead><tbody>{data.panel.map((row, i) => <tr key={i}><td>{row.test}</td><td><strong>{row.result}</strong>{'flag' in row && row.flag && <span className="flag">{row.flag}</span>}</td><td>{row.reference}</td></tr>)}</tbody></table></div><p className="sheet-note">{data.notes}</p></div>;
  }
  return <pre className="document-pre">{JSON.stringify(parsed, null, 2)}</pre>;
}
export function App(): JSX.Element {
  const [persona, setPersona] = useState<Persona>('Lab');
  const [attackerView, setAttackerView] = useState(false);
  const [simulateAttack, setSimulateAttack] = useState(false);
  const [verified, setVerified] = useState(false);
  const [cardReady, setCardReady] = useState(false);
  const [chainChecks, setChainChecks] = useState<Record<string, { checks: Check[]; height?: string; error?: string }>>({});
  const [attackerData, setAttackerData] = useState<{ id: string; envelope: string; memo: string }[]>([]);
  const [attackResult, setAttackResult] = useState<Record<string, string>>({});
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [events, setEvents] = useState<Event[]>([]);
  const [kem, setKem] = useState<Kem | null>(null);
  const [keyMatches, setKeyMatches] = useState<boolean | null>(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState<{ text: string; error?: boolean; receipt?: Receipt } | null>(null);
  const [opened, setOpened] = useState<{ id: string; raw?: string; denied?: string; preview?: string } | null>(null);
  const [upload, setUpload] = useState<{ name: string; text: string } | null>(null);
  const [doctor, setDoctor] = useState<'DoctorA' | 'DoctorB'>('DoctorA');
  const [shareRecordId, setShareRecordId] = useState('');
  const current = PEOPLE.find(p => p.id === persona)!;
  const addressOf = useCallback((id: Persona) => accounts.find(a => a.persona === id)?.address ?? PEOPLE.find(p => p.id === id)!.address, [accounts]);
  const records = useMemo(() => events.filter(e => e.op === 'add').slice().reverse(), [events]);
  const refresh = useCallback(async () => { const [a, e] = await Promise.all([api<Account[]>('/personas'), api<Event[]>('/timeline')]); setAccounts(a); setEvents(e); }, []);
  useEffect(() => { void refresh().catch(e => setMessage({ text: `${PUBLIC_DEMO ? 'Public demo unavailable' : 'Local server unavailable'}: ${e.message}`, error: true })); }, [refresh]);
  useEffect(() => {
    let live = true; setKem(null); setKeyMatches(null); setCardReady(false);
    Promise.all([getSealKeys(persona), api<Kem>(`/kem/${addressOf(persona)}`)]).then(([keys, status]) => {
      if (live) { setKem(status); setKeyMatches(!status.registered || status.publicKey === toBase64(keys.mlkemPublicKey)); }
    }).catch(e => { if (live) setMessage({ text: `Key status: ${e.message}`, error: true }); });
    void Promise.all([getSealKeys(persona), api<RecipientCard>(`/cards/${addressOf(persona)}`)]).then(([keys, card]) => {
      if (live) setCardReady(card.x25519PublicKey === Array.from(keys.x25519PublicKey, byte => byte.toString(16).padStart(2, '0')).join(''));
    }).catch(() => { if (live) setCardReady(false); });
    return () => { live = false; };
  }, [persona, addressOf]);
  async function run(label: string, action: () => Promise<void>) {
    setBusy(label); setMessage(null);
    try { await action(); } catch (e) { setMessage({ text: e instanceof Error ? e.message : String(e), error: true }); }
    finally { setBusy(''); }
  }
  async function recipient(id: Persona): Promise<SealRecipient> {
    setVerified(false);
    const address = addressOf(id);
    try {
      const [kemKey, pqKey, originalCard] = await Promise.all([
        api<Kem>(`/kem/${address}`), api<Pqc>(`/pqc-key/${address}`), api<RecipientCard>(`/cards/${address}`),
      ]);
      if (!kemKey.registered || !kemKey.publicKey) throw new Error('ML-KEM registry key is missing');
      if (!pqKey.registered || !pqKey.publicKey) throw new Error('On-chain ML-DSA key is missing');
      const card = simulateAttack ? { ...originalCard, x25519PublicKey: `${originalCard.x25519PublicKey[0] === '0' ? '1' : '0'}${originalCard.x25519PublicKey.slice(1)}` } : originalCard;
      const result = await verifiedRecipient(card, address, kemKey.publicKey, pqKey.publicKey);
      setVerified(true);
      return result;
    } catch (error) {
      throw new Error(`Recipient verification refused: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  async function register() { await run('register', async () => {
    const keys = await getSealKeys(persona);
    const receipt = await api<Receipt>('/register-kem', { persona, mlkemPublicKey: toBase64(keys.mlkemPublicKey) });
    await api<RecipientCard>('/recipient-card', { persona, mlkemPublicKey: toBase64(keys.mlkemPublicKey), x25519PublicKey: toBase64(keys.x25519PublicKey) });
    setCardReady(true);
    setKem(await api<Kem>(`/kem/${addressOf(persona)}`)); setKeyMatches(true);
    setMessage({ text: receipt.alreadyRegistered ? 'Recipient card signed; registry key already matched.' : 'Encryption key registered and recipient card signed.', receipt });
  }); }
  async function add() { await run('add', async () => {
    const id = `rec_${crypto.randomUUID().replaceAll('-', '').slice(0, 16)}`;
    const envelope = await sealFor(upload?.text ?? JSON.stringify(SAMPLE), await recipient('Patient'));
    const blob = await api<{ hash: string }>(`/blobs/${id}`, { envelope });
    const receipt = await api<Receipt>('/anchor', { persona: 'Lab', op: 'add', recordId: id, hash: blob.hash });
    setMessage({ text: 'Result sealed to Lan and anchored.', receipt }); setUpload(null); await refresh();
  }); }
  async function openRecord(event: Event) { await run('open', async () => {
    const status = persona === 'Patient' ? 'granted' : access(events, event.recordId, addressOf(persona));
    const id = persona === 'Patient' || status !== 'granted' ? event.recordId : shareId(event.recordId, persona);
    const { envelope } = await api<{ envelope: string }>(`/blobs/${id}`);
    if (status === 'revoked') { setOpened({ id, denied: 'Access revoked — this record is no longer shared with you.', preview: short(envelope, 60) }); return; }
    try { setOpened({ id, raw: await openFor(envelope, persona) }); }
    catch { setOpened({ id, denied: 'Cannot decrypt — not a recipient.', preview: short(envelope, 60) }); }
  }); }
  async function share() { await run('share', async () => {
    const id = shareRecordId || records[0]?.recordId;
    if (!id) throw new Error('Choose a record to share.');
    const { envelope } = await api<{ envelope: string }>(`/blobs/${id}`);
    const plaintext = await openFor(envelope, 'Patient');
    const rewrapped = await sealFor(plaintext, await recipient(doctor));
    const blob = await api<{ hash: string }>(`/blobs/${shareId(id, doctor)}`, { envelope: rewrapped });
    const receipt = await api<Receipt>('/anchor', { persona: 'Patient', op: 'grant', recordId: id, to: addressOf(doctor), hash: blob.hash });
    setMessage({ text: `Shared with ${nameOf(doctor)} using a new browser-sealed envelope.`, receipt }); await refresh();
  }); }
  async function revoke(event: Event, doctorId: Persona) { await run('revoke', async () => {
    const grant = events.filter(e => e.recordId === event.recordId && e.op === 'grant' && e.to === addressOf(doctorId)).at(-1);
    if (!grant) throw new Error('No grant found.');
    const receipt = await api<Receipt>('/anchor', { persona: 'Patient', op: 'revoke', recordId: event.recordId, to: addressOf(doctorId), hash: grant.hash });
    setMessage({ text: `${nameOf(doctorId)}'s future access revoked in the app.`, receipt }); await refresh();
  }); }
  function blobId(event: Event): string {
    if (event.op === 'add') return event.recordId;
    const doctor = (['DoctorA', 'DoctorB'] as const).find(id => addressOf(id) === event.to);
    if (!doctor) throw new Error('Unknown recipient in timeline event');
    return shareId(event.recordId, doctor);
  }
  async function verifyEvent(event: Event) {
    setChainChecks(previous => ({ ...previous, [event.txHash]: { checks: [], error: 'Checking chain and envelope…' } }));
    try {
      const [{ envelope }, tx] = await Promise.all([
        api<{ envelope: string }>(`/blobs/${blobId(event)}`), api<Tx>(`/tx/${event.txHash}`),
      ]);
      const hash = await envelopeHash(envelope);
      const extensions = tx.tx?.body?.extension_options ?? tx.tx?.body?.extensionOptions ?? [];
      const checks: Check[] = [
        { label: 'Transaction succeeded (code 0)', ok: Number(tx.tx_response?.code ?? -1) === 0 },
        { label: 'Memo operation, record, and recipient match', ok: tx.tx?.body?.memo?.startsWith(`sokham:${event.op}:${event.recordId}:${event.to ?? ''}:`) === true },
        { label: 'Envelope SHA-256 matches stored and anchored hash', ok: hash === event.hash && tx.tx?.body?.memo?.endsWith(`:${hash.slice(0, 16)}`) === true },
        { label: 'ML-DSA-87 hybrid signature extension present', ok: extensions.some(extension => {
          const item = extension as Record<string, unknown>;
          return (item['@type'] ?? item.typeUrl ?? item.type_url) === '/qorechain.pqc.v1.PQCHybridSignature';
        }) },
      ];
      setChainChecks(previous => ({ ...previous, [event.txHash]: { checks, height: tx.tx_response?.height } }));
    } catch (error) {
      setChainChecks(previous => ({ ...previous, [event.txHash]: { checks: [], error: error instanceof Error ? error.message : String(error) } }));
    }
  }
  async function loadAttackerView() {
    setAttackerView(true);
    try {
      const [blobs, chainRows] = await Promise.all([
        api<{ id: string; envelope: string }[]>('/blobs'),
        Promise.all(events.map(async event => ({ id: blobId(event), tx: await api<Tx>(`/tx/${event.txHash}`) }))),
      ]);
      setAttackerData(blobs.map(blob => ({ ...blob,
        memo: chainRows.filter(row => row.id === blob.id).map(row => row.tx.tx?.body?.memo ?? '(memo unavailable)').join(' · ') || '(no anchor)' })));
    } catch (error) { setMessage({ text: `Attacker view: ${error instanceof Error ? error.message : String(error)}`, error: true }); }
  }
  async function attemptAttack(id: string, envelope: string) {
    const success = await tryAttackerOpen(envelope);
    setAttackResult(previous => ({ ...previous, [id]: success ? 'Unexpectedly decrypted' : 'Decryption failed — fresh random key is not a recipient.' }));
  }
  async function fileChange(file?: File) {
    if (!file) return;
    if (file.size > 500_000) { setMessage({ text: 'File must be smaller than 500 KB.', error: true }); return; }
    setUpload({ name: file.name, text: await file.text() });
  }
  return <div className="shell">{PUBLIC_DEMO && <div className="public-demo-banner">Public read-only demo · real QoreChain testnet data · demo keyring preloaded (in real use keys never leave your device) · watch the video / <a href="https://github.com/cuongquep0102-wq/sokham" target="_blank" rel="noreferrer">run locally to send transactions ↗</a></div>}<header className="topbar"><div className="brand"><div className="brand-mark">✳</div><div><strong>SoKham</strong><span>PRIVATE HEALTH, PROVEN ON-CHAIN</span></div></div><div className="topbar-right"><i /> QoreChain Diana testnet <b>ML-KEM-1024</b><b>ML-DSA-87</b></div></header><main className="layout">
    <section className="intro"><div className="eyebrow">● &nbsp; POST-QUANTUM MEDICAL RECORDS</div><h1>Care worth protecting<br /><em>for decades.</em></h1><p>Lab results are encrypted in your browser. Lan decides who can read them. Every change leaves a verifiable trail on QoreChain.</p></section>
    <section className="persona-section"><div className="section-top"><div><div className="section-kicker">DEMO WORKSPACE</div><h2>Choose your perspective</h2></div><span>01 / 04 PERSONAS</span></div><div className="persona-grid">{PEOPLE.map(p => <button className={`persona-card ${persona === p.id ? 'selected' : ''}`} key={p.id} onClick={() => { setPersona(p.id); setOpened(null); setMessage(null); setVerified(false); }}><span className={`avatar ${p.color}`}>{p.avatar}</span><span><strong>{p.name}</strong><small>{p.role}</small></span><span className="persona-check">{persona === p.id ? '✓' : '↗'}</span></button>)}</div><button className={`attacker-tab ${attackerView ? 'active' : ''}`} onClick={() => { if (attackerView) setAttackerView(false); else void loadAttackerView(); }}>☠ Attacker view</button></section>
    {attackerView ? <section className="panel attacker-panel"><div className="section-kicker">SERVER + CHAIN DUMP</div><h2>What a hacker who dumps the server and the chain gets</h2><p>Harvest now, decrypt later? With ML-KEM-1024 there's nothing to decrypt.</p>{attackerData.length === 0 ? <div className="timeline-empty">No stored envelopes yet.</div> : attackerData.map(row => <div className="attacker-row" key={row.id}><strong>{row.id}</strong><small>{new TextEncoder().encode(row.envelope).length} bytes · ciphertext {short(row.envelope, 42)}</small><code>On-chain memo: {row.memo}</code><button className="button attacker-button" onClick={() => void attemptAttack(row.id, row.envelope)}>Try to decrypt</button>{attackResult[row.id] && <span className="attack-result">{attackResult[row.id]}</span>}</div>)}</section> : <div className="workspace-grid"><div className="workspace-main"><section className="panel identity-panel"><div className="panel-heading"><div><div className="section-kicker">CURRENT IDENTITY</div><h2>{current.name}'s workspace</h2></div><span className="identity-pill">{current.role}</span></div><div className="address-row"><span className={`avatar ${current.color}`}>{current.avatar}</span><div><small>QORECHAIN ADDRESS</small><code>{addressOf(persona)}</code></div><button className="icon-button" title="Copy address" onClick={() => void navigator.clipboard.writeText(addressOf(persona)).then(() => setMessage({ text: 'Address copied.' }))}>⧉</button></div><div className="key-row"><div><strong><i className={`status-dot ${kem?.registered && keyMatches ? 'green' : ''}`} />{kem === null ? 'Checking registry…' : kem.registered ? keyMatches ? 'Encryption key registered' : 'Registered key differs from this browser' : 'Encryption key not registered'}</strong><p>{kem?.registered && keyMatches ? 'Public key is on-chain. Your secret seed stays in this browser.' : kem?.registered && !keyMatches ? 'Restore the original browser storage before opening records.' : 'Publish only the public half of your browser key.'}</p></div>{!PUBLIC_DEMO && <button className="button secondary" disabled={!!busy || kem === null || !!kem.registered && !!keyMatches && cardReady} onClick={() => void register()}>{busy === 'register' ? 'Registering…' : 'Register my encryption key'}</button>}</div>{kem?.registered && keyMatches && cardReady && <div className="card-ready">ML-DSA-87 recipient card signed ✓</div>}</section>
    {persona === 'Lab' && !PUBLIC_DEMO && <section className="panel action-panel"><label className="attack-toggle"><input type="checkbox" checked={simulateAttack} onChange={e => { setSimulateAttack(e.target.checked); setVerified(false); }} /> Simulate key substitution attack</label><div className="section-kicker">01 · CREATE A RECORD</div><h2>Seal a lab result for Lan</h2><p className="muted">Only Lan's registered ML-KEM key can unlock this result. The local server stores ciphertext; the chain records its hash.</p><div className="sample-card"><span className="sample-icon">▤</span><div><strong>{upload?.name ?? 'Complete blood count + lipid panel'}</strong><small>{upload ? 'Local file · read only in this browser' : 'Sample result · 4 measurements · JSON'}</small></div><span>{upload ? 'UPLOADED' : 'PRESET'}</span></div>{verified && <div className="verified-badge">Recipient verified: ML-DSA-87 card ✓ · registry key ✓</div>}<div className="action-footer"><label className="upload-link">↑ Upload JSON or text<input type="file" accept=".json,.txt,application/json,text/plain" onChange={e => void fileChange(e.target.files?.[0])} /></label><button className="button primary" disabled={!!busy} onClick={() => void add()}>{busy === 'add' ? 'Sealing & anchoring…' : 'Seal & add record'} →</button></div></section>}
    {persona !== 'Lab' && <section className="panel records-panel"><div className="panel-heading"><div><div className="section-kicker">{persona === 'Patient' ? '02 · MY HEALTH RECORDS' : '03 · SHARED WITH ME'}</div><h2>{persona === 'Patient' ? 'Your records' : 'Record access'}</h2></div><span className="count-pill">{records.length} {records.length === 1 ? 'record' : 'records'}</span></div>{records.length === 0 ? <div className="empty">◇<strong>No records yet</strong><p>Switch to Diag Lab to seal a sample result for Lan.</p></div> : <div className="record-list">{records.map(event => { const status = persona === 'Patient' ? 'owner' : access(events, event.recordId, addressOf(persona)); return <div className="record-card" key={event.recordId}><span className="record-icon">✚</span><div className="record-body"><strong>Blood test result</strong><small>Lan Nguyen · {date(event.at)}</small><code>{short(event.recordId)}</code>{persona === 'Patient' && <div className="grant-list">{(['DoctorA', 'DoctorB'] as const).filter(d => access(events, event.recordId, addressOf(d)) === 'granted').map(d => <span className="grant-chip" key={d}>Shared: {nameOf(d)} {!PUBLIC_DEMO && <button disabled={!!busy} onClick={() => void revoke(event, d)}>Revoke ×</button>}</span>)}</div>}</div><div className="record-actions"><span className={`access-label ${status}`}>{status === 'owner' ? 'YOUR RECORD' : status === 'granted' ? 'SHARED WITH YOU' : status === 'revoked' ? 'REVOKED' : 'NO ACCESS'}</span><button className="button small" disabled={!!busy || status === 'revoked'} onClick={() => void openRecord(event)}>{status === 'revoked' ? 'Access denied' : busy === 'open' ? 'Opening…' : 'Open →'}</button></div></div>; })}</div>}{persona === 'Patient' && records.length > 0 && !PUBLIC_DEMO && <div className="share-box"><div><strong>Share with a doctor</strong><small>Lan opens the result locally and seals a new envelope for the chosen doctor.</small></div>{verified && <div className="verified-badge">Recipient verified: ML-DSA-87 card ✓ · registry key ✓</div>}<div className="share-controls"><select aria-label="Choose record" value={shareRecordId || records[0].recordId} onChange={e => setShareRecordId(e.target.value)}>{records.map(e => <option key={e.recordId} value={e.recordId}>{short(e.recordId)}</option>)}</select><select aria-label="Choose doctor" value={doctor} onChange={e => setDoctor(e.target.value as 'DoctorA' | 'DoctorB')}><option value="DoctorA">Dr. Minh</option><option value="DoctorB">Dr. Khoa</option></select><button className="button primary" disabled={!!busy} onClick={() => void share()}>{busy === 'share' ? 'Sharing…' : 'Share record →'}</button></div></div>}</section>}
    {opened && <section className={`panel opened-panel ${opened.denied ? 'denied' : ''}`}><div className="panel-heading"><div><div className="section-kicker">{opened.denied ? 'ACCESS CONTROL' : 'DECRYPTED IN YOUR BROWSER'}</div><h2>{opened.denied ?? 'Lab result'}</h2></div><button className="icon-button" onClick={() => setOpened(null)}>×</button></div>{opened.raw ? <Content raw={opened.raw} /> : <div className="cipher-preview"><small>CIPHERTEXT PREVIEW · NO PLAINTEXT AVAILABLE</small><code>{opened.preview}</code></div>}</section>}
    <section className="explainer"><span>✧</span><div><h3>What lives where?</h3><p><strong>On QoreChain:</strong> public encryption keys, hashes, and grant or revoke proofs. <strong>In your browser:</strong> secret keys, plaintext, encryption, and decryption. The {PUBLIC_DEMO ? 'public demo snapshot' : 'local server'} keeps ciphertext envelopes only.</p><small>Revocation blocks future reads here; it cannot erase copies already opened.</small></div></section></div>
    <aside className="panel timeline-panel"><div className="panel-heading"><div><div className="section-kicker">LIVE AUDIT TRAIL</div><h2>Timeline</h2></div><button className="icon-button" title="Refresh timeline" onClick={() => void refresh().catch(e => setMessage({ text: e.message, error: true }))}>↻</button></div><p className="muted">Each change is anchored by a hybrid-signed transaction.</p>{events.length === 0 ? <div className="timeline-empty">No anchored events yet. Add a lab result to start the trail.</div> : <div className="timeline-list">{events.slice().reverse().map((event, i) => <div className="timeline-event" key={`${event.txHash}-${i}`}><span className={`timeline-node ${event.op}`}>{event.op === 'add' ? '+' : event.op === 'grant' ? '↗' : '×'}</span><div><div className="timeline-event-top"><strong>{event.op === 'add' ? 'Record added' : event.op === 'grant' ? 'Access granted' : 'Access revoked'}</strong><time>{date(event.at)}</time></div><p>{nameOf(event.persona)} → {event.to === addressOf('DoctorA') ? 'Dr. Minh' : event.to === addressOf('DoctorB') ? 'Dr. Khoa' : 'Lan'}</p><a href={`https://explore.qore.network/tx/${event.txHash}?network=testnet`} target="_blank" rel="noreferrer">{short(event.txHash)} ↗</a><button className="verify-button" onClick={() => void verifyEvent(event)}>Verify on-chain</button>{chainChecks[event.txHash] && <div className="verify-checklist">{chainChecks[event.txHash].height && <strong>Block {chainChecks[event.txHash].height}</strong>}{chainChecks[event.txHash].error && <span className="failed">{chainChecks[event.txHash].error}</span>}{chainChecks[event.txHash].checks.map(check => <span className={check.ok ? 'passed' : 'failed'} key={check.label}>{check.ok ? '✓' : '✗'} {check.label}</span>)}</div>}</div></div>)}</div>}</aside></div>}
    {message && <div className={`toast ${message.error ? 'error' : ''}`} role="status"><span>{message.error ? '!' : '✓'}</span><div>{message.text}{message.receipt?.txHash && <a href={`https://explore.qore.network/tx/${message.receipt.txHash}?network=testnet`} target="_blank" rel="noreferrer">View transaction ↗</a>}</div><button onClick={() => setMessage(null)}>×</button></div>}
  </main><footer><span>✳ SoKham</span><span>Encrypted care, verifiable trust.</span><span>QoreChain Diana testnet</span></footer></div>;
}
