# SoKham — post-quantum medical records on QoreChain

> **Live demo (read-only, real testnet data):** https://sokham.vercel.app · **Video:** see project page · Run locally to send real transactions (Quickstart below).

![SoKham lab workspace after sealing a record, with a verified recipient badge and audit timeline](tests/shots/04-lab-seal-add.png)

Medical records stay sensitive for decades, which makes them attractive to a **harvest-now-decrypt-later** adversary. SoKham is a four-persona QoreChain Diana testnet demo: Diag Lab seals a result in the browser to patient Lan's registered ML-KEM-1024 key; Lan opens it locally and seals a separate copy for Dr. Minh; Dr. Khoa cannot decrypt it. Browser sealing uses QoreSeal's ML-KEM-1024 + X25519 hybrid mode, and an ML-DSA-87-signed recipient card is checked against both on-chain public keys before every seal. Native add, grant, and revoke transactions carry hybrid secp256k1 + ML-DSA-87 signatures and leave a verifiable audit trail.

## Encrypted Apps requirements

| Requirement | Implementation and evidence |
| --- | --- |
| ML-KEM-1024 encryption | [Browser crypto](app/src/crypto.ts) calls QoreSeal `seal` and `open` with `mode: 'hybrid'` (ML-KEM-1024 + X25519). The [CLI e2e](scripts/e2e.ts) separately exercises `mode: 'mlkem'`. |
| Registered recipient encryption keys | [Browser key generation](app/src/crypto.ts) keeps a per-persona seal seed in browser localStorage. [Signer API](server/src/index.ts) submits its public ML-KEM key; [chain code](server/src/chain.ts) uses `MsgRegisterKEMKey` and reads the registry. |
| ML-DSA key binding and safe recipient resolution | [Chain code](server/src/chain.ts) bootstraps each account's ML-DSA-87 key with `MsgRegisterPQCKeyV2` and proof of possession. The [signer API](server/src/index.ts) signs a QoreSeal recipient card using the account's registered signing key; the [UI](app/src/App.tsx) fetches the on-chain ML-DSA and ML-KEM keys and [verifies the card](app/src/crypto.ts) before sealing. The key-substitution toggle demonstrates refusal. |
| Client-side encryption and decryption | [Browser crypto](app/src/crypto.ts) creates seal keys, encrypts, and decrypts locally. [Server storage](server/src/index.ts) receives serialized ciphertext envelopes and public key material, never seal seeds or plaintext. |
| Hybrid-signed testnet transactions | [Native signer](server/src/chain.ts) sends add, grant, and revoke anchors as 1-uqor self-transfers with `sokham:` memos. The [UI checklist](app/src/App.tsx) checks the committed transaction, memo, envelope hash, and `PQCHybridSignature` extension. See [confirmed transactions](#verified-diana-testnet-transactions). |

## Architecture

```mermaid
flowchart LR
  subgraph Browser[Browser: four demo personas]
    B[Seal seeds in localStorage<br/>ML-KEM-1024 + X25519]
    C[QoreSeal seal/open<br/>recipient-card verification]
    U[Record, share, audit UI]
    B --> C --> U
  end
  subgraph Local[Local Node service]
    S[Signer: demo mnemonic<br/>ML-DSA cards + native txs]
    D[Ciphertext envelope files<br/>timeline metadata]
  end
  subgraph Chain[QoreChain Diana testnet]
    K[ML-DSA and ML-KEM registries]
    T[Hybrid-signed anchors<br/>memo + hash prefix]
  end
  U -->|public card fields and anchor requests| S
  U -->|ciphertext only| D
  U -->|registry and tx queries via local API| S
  S -->|registration and anchors| Chain
  S -->|public registry keys and tx receipts| U
  C -->|verified keys before sealing| U
```

| Location | Data and action |
| --- | --- |
| Browser | ML-KEM-1024 + X25519 seal secrets, plaintext, encryption/decryption, recipient-card verification. A per-persona seed is stored in localStorage. |
| Local signer and blob store | Demo transaction mnemonic in root `.env`; recipient cards signed over **public** key fields; serialized ciphertext envelopes; timeline metadata and full SHA-256 envelope hashes. |
| QoreChain native lane | Registered ML-DSA-87 and ML-KEM-1024 public keys; registration transactions; hybrid-signed 1-uqor self-transfer anchors with operation, record ID, recipient, and the **first 16 hex characters** of the envelope hash in the memo. Plaintext and ciphertext are not posted on-chain. |

## Run locally

Use Node 22 and npm. The root `.env` must contain a demo `DEMO_MNEMONIC` for the four derived testnet accounts; fund its Lab address first. See [.env.example](.env.example). Do not use a valuable wallet mnemonic. The signer binds to `127.0.0.1:8787`; Vite serves the UI at `http://localhost:5173`.

```sh
PATH=/opt/homebrew/opt/node@22/bin:$PATH npm install
PATH=/opt/homebrew/opt/node@22/bin:$PATH npm --prefix app install
PATH=/opt/homebrew/opt/node@22/bin:$PATH npm --prefix server install
cp .env.example .env
# Set DEMO_MNEMONIC in .env, then faucet-fund the Lab qor1 address.
cd server
PATH=/opt/homebrew/opt/node@22/bin:$PATH npm run status
PATH=/opt/homebrew/opt/node@22/bin:$PATH npm run fund
PATH=/opt/homebrew/opt/node@22/bin:$PATH npm run e2e
cd ..
PATH=/opt/homebrew/opt/node@22/bin:$PATH npm run dev
```

From another terminal, run the browser flow with `PATH=/opt/homebrew/opt/node@22/bin:$PATH node tests/ui.e2e.mjs`. The UI test uses Chrome through Playwright, writes screenshots to [tests/shots](tests/shots), and keeps a local browser profile and resume state in ignored test files. Run the CLI e2e before `npm run dev` because it starts its own server on port 8787. `fund`, `e2e`, and a fresh UI run send real testnet transactions and consume test QOR; `status` does not. See [the UI test](tests/ui.e2e.mjs) for its exact assertions.

## Public read-only Vercel demo

The [Vercel configuration](vercel.json) builds `app/dist` with `VITE_PUBLIC_DEMO=1`. Its Node function serves ciphertext envelopes, recipient cards, and the timeline from [demo/snapshot](demo/snapshot), and proxies public KEM, ML-DSA, and transaction queries to the Diana REST API. The snapshot omits `blood_4298d24a` because its envelopes use earlier seal keys. It also omits one earlier grant event whose envelope was overwritten by a later grant; all nine displayed events retain a matching ciphertext and verifiable testnet anchor. The four demo seal seeds in [demo/keyring.json](demo/keyring.json) are intentionally public and preloaded into browser localStorage only for this demo; never use these seeds for private records. The serverless function has no mnemonic, signing code, or write endpoints. No Vercel environment secrets are needed.

The supervisor can deploy from the repository root with `PATH=/opt/homebrew/opt/node@22/bin:$PATH vercel`. That CLI command may first require Vercel login and project setup. To send real testnet transactions, clone the repository and use the local signer flow above.

## Verified Diana testnet transactions

The [recorded CLI run](E2E_RESULT.md) passed for `blood_4298d24a` on 2026-12-02. These are its confirmed hashes; select **Testnet** in the explorer if needed. The Playwright browser UI test also passed on testnet using separate transactions; its [assertions](tests/ui.e2e.mjs) and [screenshots](tests/shots) cover the hybrid card flow.

| Operation | Transaction |
| --- | --- |
| Fund Dr. Minh | [69D348B8…945D22C6F0](https://explore.qore.network/tx/69D348B867E3B55DBB84FF59EB507D855113E39D86DDF5ADCBEE3A945D22C6F0?network=testnet) |
| Fund Dr. Khoa | [E52E4143…1B0A023E](https://explore.qore.network/tx/E52E414368CE3E5D81D5004680F17617F970C8C8CE312877BAF9E7991B0A023E?network=testnet) |
| Fund Lan | [76F052C4…967926024](https://explore.qore.network/tx/76F052C40D3496A7FE8673894F210AC05C58FF642AD34E96C0E8348967926024?network=testnet) |
| Register Lan's ML-KEM key | [F8275BC4…A6BCDCD7](https://explore.qore.network/tx/F8275BC41BBE41D96601965DA1846612EAC269F733BE3F9B9E292EC8A6BCDCD7?network=testnet) |
| Register Dr. Minh's ML-KEM key | [8E544C6D…B2254A7D](https://explore.qore.network/tx/8E544C6D74920D9ED343D9E2A32013283980B0847D061F85954883ACB2254A7D?network=testnet) |
| Register Dr. Khoa's ML-KEM key | [0EC29936…8B8B886F](https://explore.qore.network/tx/0EC299361AA501C914A54C6D685D13638A438F919E9F6D74B66915A86B8B886F?network=testnet) |
| Add record | [8A6EF9A9…D818BE3A](https://explore.qore.network/tx/8A6EF9A9DFC1E7D7969C09BE366433DA516B4DFA738EFED2E9DE89C3D818BE3A?network=testnet) |
| Grant Dr. Minh | [FA919927…FF5B58](https://explore.qore.network/tx/FA9199271605AC98A62DD1DD203B269B410F99638CB5C2B9B30CD11DB4FF5B58?network=testnet) |
| Revoke Dr. Minh | [978819B6…E0507](https://explore.qore.network/tx/978819B6B26A990BBB1985A365510B282055C0862016A9590718D7DA472E0507?network=testnet) |

Demo native addresses: Diag Lab `qor1uekhgvh5v6xypcmglm5pyzdcp30gz8erwscmd5`; Lan `qor1kmke0507336crd2rle49v2zu07daxtl8tnplnv`; Dr. Minh `qor10reupcclglrjkmj73gn7gzdtqutfle8nypw6c0`; Dr. Khoa `qor10eapu9e8ax4ptf065mewdyq252yw3yyrte5e4r`.

## Limits of this demo

- QoreX rejects dApp `MsgRegisterKEMKey`, so this local signer service plays each persona's wallet for registrations and anchors. It holds demo transaction keys and signs cards, but it receives only public seal keys and never sees seal secrets. It is **not** a production custody or authorization design.
- Revocation blocks future reads in the UI. A doctor who already opened or retained an envelope can still read that copy; the ciphertext file remains in the local store.
- The blob store and timeline are local files. The on-chain memo contains a 64-bit hash prefix, while the full envelope hash is in local metadata; the UI checklist compares both. There is no smart contract enforcing record access.
- The four personas share one browser profile in the demo, with separate localStorage seeds. This is a demonstration of envelope recipient selection, not isolation between real users or devices.
- The configured transaction fee cap is 1.2 QOR per transaction (8 million gas at 0.15 uqor/gas); a fresh demo needs enough test QOR for registrations and anchors.

See [Threat model](THREAT_MODEL.md), [AI usage](AI_USAGE.md), [video shot list](VIDEO_SCRIPT.md), and [submission checklist](SUBMISSION.md).

## Credits and dependencies

Direct open-source dependencies and version specs below come from the root, app, and server `package.json` files. `@qorechain/pqc` and `@qorechain/wallet-adapter` are declared in the app package, but no current app/server/script source imports them directly; the live flow uses QoreSeal, QoreSign, and the SDK.

| Package | Declared version | Role |
| --- | --- | --- |
| `@qorechain/qoreseal` | app `^0.1.0`; server `0.1.0` | Seal envelopes and recipient cards |
| `@qorechain/qoresign` | app `^0.2.0`; server `0.2.0` | Account key proof and signing utilities |
| `@qorechain/sdk` | app `^0.14.0`; server `0.14.0` | Accounts, registry messages, native transactions |
| `@qorechain/pqc` | app `^0.2.3` | Declared, not directly imported by application source |
| `@qorechain/wallet-adapter` | app `^0.6.0` | Declared, not used by the current local-signer flow |
| `react`, `react-dom` | `^18.3.1`, `^18.3.1` | Browser UI |
| `express`, `dotenv` | `^4.21.2`, `^16.4.7` | Local API and `.env` loading |
| `vite`, `@vitejs/plugin-react` | `^5.4.0`, `^4.3.0` | App development and build |
| `typescript`, `tsx` | `^5.6.3`, `^4.20.0` | Type checking and server/scripts execution |
| `playwright` | `^1.65.2` | Browser UI e2e and screenshots |
| `concurrently` | `^10.1.0` | Run app and server together |
| `@types/react`, `@types/react-dom` | `^18.3.0`, `^18.3.0` | React type declarations |
| `@types/express`, `@types/node` | `^4.17.21`, `^22.15.0` | Server and Node type declarations |

Licensed under [MIT](LICENSE).
