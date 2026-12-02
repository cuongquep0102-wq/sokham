# Build Before Q-Day submission checklist

Use the [Build Before Q-Day project form](https://build.qorechain.io/start). Its current guidance requires a public repository, MIT or Apache-2.0 license, README, video of at most three minutes, and a testnet address; the cover is optional but has strict dimensions if supplied. There is no separate final submit button: the project is frozen at **2026-12-02 23:59 UTC**.

## Form fields and assets

- [ ] **Name:** `SoKham`
- [ ] **Tagline:** `Post-quantum medical records with patient-controlled sharing on QoreChain`
- [ ] **Description:** “SoKham seals medical results in the browser with ML-KEM-1024 + X25519, verifies ML-DSA-87-signed recipient cards against on-chain keys, and records hybrid-signed add, grant, and revoke anchors on QoreChain Diana. The demo shows Lan sharing with Dr. Minh, Dr. Khoa being unable to decrypt, and a key-substitution attempt being refused.”
- [ ] **How it's made:** Summarize the [README architecture](README.md#architecture): React/Vite browser crypto via QoreSeal; QoreSign recipient cards; QoreChain SDK native signer and registry; local Express ciphertext store; Playwright UI test on Diana. State that QoreX rejects dApp KEM registration, so the local demo signer holds persona transaction keys and never receives seal secrets. State that the on-chain memo commits a 16-character hash prefix.
- [ ] **Category:** `Encrypted Apps`.
- [ ] **AI-Native:** Tick it and link [AI_USAGE.md](AI_USAGE.md); Henry chose and reviewed the project, with Claude Code and Codex CLI contributing as documented.
- [ ] **Repository:** Link the public GitHub repository after the supervisor commits and pushes. Confirm GitHub detects [MIT](LICENSE) and the root [README](README.md). Install the **QoreChain Build GitHub App** on that repository from My space.
- [ ] **Video:** Link or upload the final working demo, at most 3 minutes; use [VIDEO_SCRIPT.md](VIDEO_SCRIPT.md). Recording and upload are human steps.
- [ ] **Cover:** If supplied, use a **16:9 JPG, PNG, or WebP**, at least **1200 × 675**, at most **5 MB**. The tall [UI screenshots](tests/shots) are evidence but are not themselves 16:9 covers.
- [ ] **Testnet addresses:** Add at least one `qor1` address; recommended: Diag Lab `qor1uekhgvh5v6xypcmglm5pyzdcp30gz8erwscmd5`, Lan `qor1kmke0507336crd2rle49v2zu07daxtl8tnplnv`, Dr. Minh `qor10reupcclglrjkmj73gn7gzdtqutfle8nypw6c0`, Dr. Khoa `qor10eapu9e8ax4ptf065mewdyq252yw3yyrte5e4r`. Link the [confirmed CLI transactions](E2E_RESULT.md) if the form allows supporting evidence.

## Exact kits and network features to tick

These selections follow actual imports in [app/src](app/src), [server/src](server/src), and [scripts](scripts), plus the confirmed [Diana test](E2E_RESULT.md). The [kits catalog](https://build.qorechain.io/kits) and project pages use these display names.

| Form group | Tick | Code evidence |
| --- | --- | --- |
| Kits | **QoreSeal** | `@qorechain/qoreseal` in [browser crypto](app/src/crypto.ts) and [server API](server/src/index.ts) |
| Kits | **QoreSign** | `@qorechain/qoresign` in [chain signer](server/src/chain.ts) and [server API](server/src/index.ts) |
| Kits | **QoreChain SDK** | `@qorechain/sdk` in [chain signer](server/src/chain.ts), [config](server/src/config.ts), and [server API](server/src/index.ts) |
| Network features | **Hybrid ML-DSA-87 transactions** | `EthNativeSigner` hybrid mode for KEM and add/grant/revoke in [chain signer](server/src/chain.ts); UI checks `PQCHybridSignature` in [App.tsx](app/src/App.tsx) |
| Network features | **PQC key registration with proof of possession** | `registerPqcKeyV2` and `signProofOfPossession` in [chain signer](server/src/chain.ts) |
| Network features | **QoreSeal and the encryption key registry** | `registerKemKey`/`fetchKemKey` in [chain signer](server/src/chain.ts), then card and registry verification before browser sealing in [App.tsx](app/src/App.tsx) |

Do **not** tick `qorechain-pqc`, QoreX integrations, create-qorechain-dapp, EVM windows, Solidity PQC checks, cross-VM, smart accounts, AMM, fUSD/fETH/fBTC test tokens, or MCP/qore CLI for this submission. `@qorechain/pqc` and `@qorechain/wallet-adapter` appear as app dependencies but have no direct imports in the current application, server, scripts, or UI test; no EVM contract or precompile call is in the implemented flow.
