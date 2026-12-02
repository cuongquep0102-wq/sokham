# SoKham — post-quantum encrypted medical records on QoreChain

Hackathon: "Build Before Q-Day" (build.qorechain.io). Track: **Encrypted Apps**.
Hard deadline: **2026-12-02 23:59 UTC** (= 06:59 ICT Dec 3). Repo must be public, MIT, before then.

## Pitch (one line)
Lab results must stay secret for decades — exactly the data attackers "harvest now, decrypt later".
SoKham encrypts them in the browser with ML-KEM-1024 to the patient's registered key; the patient
re-shares to one specific doctor; every grant/revoke is a hybrid-signed (secp256k1 + ML-DSA-87) tx on QoreChain.

## Track requirements → how we meet them
| Requirement (Encrypted Apps) | Implementation |
|---|---|
| ML-KEM-1024 encryption | `@qorechain/qoreseal` envelopes (fallback: `@qorechain/pqc`) |
| Registered recipient keys | QoreSeal on-chain key registry (or our contract if registry unusable) |
| ML-DSA key binding | ML-KEM pubkey bound to account by ML-DSA-87 signature (QoreSign / pqc) |
| Client-side encrypt/decrypt | All crypto in browser; server/chain only sees ciphertext + hashes |
| Hybrid-signed testnet tx | Grants/revokes sent via QoreX / SDK hybrid signing |

## Demo story (video ≤ 3 min)
1. Personas: **Lab** (Diag Lab), **Patient** (Lan), **Doctor A** (Dr. Minh), **Doctor B** (Dr. Khoa, not authorized).
2. Lab uploads a blood-test PDF/JSON → encrypted in browser to Lan's registered ML-KEM key → ciphertext stored, sha256 + envelope hash anchored on chain.
3. Lan opens it (decrypts locally). Lan clicks "Share with Dr. Minh" → re-encrypts to Dr. Minh's key → grant tx (explorer link).
4. Dr. Minh opens it ✅. Dr. Khoa tries → cannot decrypt ❌ (shows only ciphertext).
5. Lan revokes → revoke tx on chain; future reads denied in UI (threat model is honest: revoke can't un-see).
6. Audit timeline: every event with explorer link.

## Architecture v2 (DECIDED after Phase 1 recon — supersedes v1 below)
QoreX rejects MsgRegisterKEMKey from dApps and opening EVM windows, so:
- **4 personas = demo chain accounts** from `DEMO_MNEMONIC` via `deriveUnifiedAccount`: Lab=0, Doctor A=1, Doctor B=2, **Patient=3**.
- **Seal keys (ML-KEM-1024 + X25519) are generated in the browser** per persona (`generateSealKeys`, kept in localStorage). Secrets never leave the browser.
- **Local signer service** `server/` (Node 22, Express, port 8787) plays the role of each persona's wallet: holds chain signing keys from `.env`, and submits **native hybrid-signed (secp256k1 + ML-DSA-87)** txs via `EthNativeSigner`:
  - `POST /api/register-kem {persona, mlkemPublicKey}` → `MsgRegisterKEMKey` (QoreSeal registry). Ensure ML-DSA key registered first (bootstrap).
  - `POST /api/anchor {persona, op, recordId, to?, hash}` → tiny `MsgSend` (1 base unit) with memo `sokham:<op>:<recordId>:<to?>:<hash16>`; ops: `add`, `grant`, `revoke`. Returns txHash.
  - `POST/GET /api/blobs/:id` → stores/serves serialized envelopes (ciphertext only) in `data/`.
  - `GET /api/kem/:address` → proxy to REST `/qorechain/pqc/v1/kem/{address}` (avoid CORS).
  - `GET /api/timeline` → list of anchored events with tx hashes.
- If time allows: recipient cards (`signRecipientCard`, server signs with persona ML-DSA key) → hybrid mode. Default: `mode: 'mlkem'`.
- Recipient keys are always **fetched from the on-chain registry** before sealing (proves the registry is used).
- No EVM contract (stretch only).
- `scripts/fund.ts` distributes QOR from Lab (faucet-funded) to the other 3 personas. `scripts/e2e.ts` runs the full flow headless.
- Honest note in README: production would let QoreX sign these; today QoreX blocks KEM registration from dApps.

## Architecture v1 (superseded)
- `app/` — web app from `create-qorechain-dapp` (full-stack web template). QoreX connect for the Patient.
- `contracts/` — `SoKhamRegistry.sol` on EVM lane (chain id 9800): `addRecord(recordId, dataHash, envelopeHash, patient)`,
  `grant(recordId, doctor, envelopeHash)`, `revoke(recordId, doctor)`, events for everything. Foundry or Hardhat tests.
  If QoreSeal registry is unusable, add `registerKey(mlkemPub, mldsaPub, mldsaSigOverBinding)` here and verify via `pqcVerify` precompile (0x…0a01).
- Ciphertext blobs: stored by a tiny API route in the app (`data/` folder, JSON). Only ciphertext ever leaves the browser.
- Demo personas other than the QoreX-connected patient: HD accounts derived from `DEMO_MNEMONIC` in `.env` (gitignored), funded from faucet.
- `scripts/e2e.ts` — runs the whole flow headless against testnet and prints tx hashes + explorer links (proof it works without UI).

## Network
- Cosmos chain id `qorechain-diana`, EVM chain id `9800`
- EVM RPC https://evm-testnet.qore.host · REST https://api-testnet.qore.host · RPC https://rpc-testnet.qore.host
- Explorer https://explore.qore.network · Faucet https://dashboard.qorechain.io/faucet · Docs https://docs.qorechain.io

## Phases (Codex executes, Claude reviews between phases)
| # | Phase | Target time (ICT) | Done when |
|---|---|---|---|
| 1 | Recon + scaffold: read kit READMEs, write `NOTES.md` with real APIs, scaffold app | 23:00–23:40 | `NOTES.md` exists, app builds |
| 2 | Contract + tests + deploy script | 23:40–00:40 | tests pass; deploy script ready |
| 3 | Crypto lib + `scripts/e2e.ts` on testnet | 00:40–02:30 | e2e prints real tx hashes |
| 4 | UI (4 persona tabs, timeline, explorer links) | 02:30–04:15 | full flow clickable locally |
| 5 | Docs: README, THREAT_MODEL.md, AI_USAGE.md, LICENSE, VIDEO_SCRIPT.md | 04:15–04:45 | files complete |
| 6 | Human: record video, cover image, push public repo, fill project page | 04:45–06:30 | submitted |

Cut-lines if late: drop revoke UI (keep in contract) → drop Doctor B → drop custom contract and anchor via plain memo tx.

## Human-only tasks (Henry)
- Registration on build.qorechain.io complete (GitHub + X + QoreX testnet address).
- Faucet funding (may need captcha) for the QoreX address and the demo mnemonic address.
- QoreX browser extension for the demo; record video; create public GitHub repo; cover image.
