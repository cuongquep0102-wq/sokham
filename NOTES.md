# Phase 1 — QoreChain API recon (2026-12-02)

Read the installed npm artifacts under `app/node_modules/@qorechain/*`: package READMEs, exported `.d.ts` declarations, and `@qorechain/wallet-adapter/src/qorex.js`. Versions: `sdk@0.14.0`, `qoreseal@0.1.0`, `qoresign@0.2.0`, `pqc@0.2.3`, `wallet-adapter@0.6.0`. I also read the SDK's installed `@qorechain/evm@0.14.0` README and declarations for deployment and precompiles. These are package APIs, not invented wrappers. Network actions below remain to be tested with funded accounts.

## Demo accounts to fund

Generated with `generateMnemonic(256)` from `@qorechain/sdk`; the fresh 24-word phrase is **only** in root `.env` (gitignored, mode 0600). `deriveUnifiedAccount(mnemonic, index)` uses `m/44'/60'/0'/0/{index}`: each row's `qor1` and `0x` are two encodings of one 20-byte account, not two funding targets. Patient remains the human's QoreX account.

| Persona | HD index | Native address | EVM address |
| --- | ---: | --- | --- |
| Lab | 0 | `qor1uekhgvh5v6xypcmglm5pyzdcp30gz8erwscmd5` | `0xE66d7432f4668C40E368FEE81209b80C5E811F23` |
| Doctor A | 1 | `qor10reupcclglrjkmj73gn7gzdtqutfle8nypw6c0` | `0x78F3c0e31f47C72B6e5E8A27e409AB07169fe4F3` |
| Doctor B | 2 | `qor10eapu9e8ax4ptf065mewdyq252yw3yyrte5e4r` | `0x7e7A1e1727E9AA15a5FAa6F2e6900Aa288e89083` |
| Patient | 3 | `qor1kmke0507336crd2rle49v2zu07daxtl8tnplnv` | `0xb6ED97D1Fe8c7581b543Fe6a56285C7F9bd32fe7` |

Fund the `qor1` form of any persona that must send native transactions. The same account's `0x` form is used for EVM transactions. No private key or mnemonic should enter the browser bundle. Architecture v2 uses the index-3 Patient account, not the human QoreX account mentioned in Phase 1.

## Phase 2 implementation notes

- `EthNativeSigner` accepts `signMode: 'classical'` for the one-time `MsgRegisterPQCKeyV2` bootstrap and defaults to `hybrid` afterward. The signer takes `{chainId, accountNumber, sequence, messages, fee, memo}` and a transport with `broadcastTx(Uint8Array)`; `signAndBroadcast` resolves the live sign-bytes version from REST. Source: installed SDK `dist/index.d.ts` around `EthNativeSigner`, plus README eth-native section.
- `buildRegisterPqKeyMessage` from `@qorechain/qoresign` creates the bootstrap `Any`, using the unified account's ML-DSA key and 33-byte compressed classical public key. `fetchPqcStatus({rest,address})` returns `registered`, and `isRegisteredPqcKey` compares its reported key with the derived key. The SDK caches status, so `clearPqcStatusCache()` is called after bootstrap. Sources: installed QoreSign `dist/index.d.ts` and SDK `dist/index.d.ts`.
- `msg.pqc.registerKemKey({sender, publicKey})` creates the KEM message; `validateKemPublicKey` checks ML-KEM-1024 keys. `fetchKemKey({rest,address})` reads `GET /qorechain/pqc/v1/kem/{address}`. `msg.bank.send` creates the 1-uqor memo anchor and funding transfers. Source: installed SDK declarations and KEM section.
- Native txs use a conservative 8,000,000 gas cap at 0.15 uqor/gas = 1.2 QOR maximum fee per tx. `fund.ts` sends 6 QOR to each recipient, enough for Patient bootstrap, KEM, grant and revoke at that cap. Lab needs at least 24 QOR for those transfers plus its bootstrap, three sends and add anchor. This is a cap-based estimate; live simulation and fee use remain to be verified when funded.
- `explore.qore.network/tx/{native hash}` is the documented explorer route. The standalone explorer defaults to mainnet, so select Testnet for Diana hashes. Source: https://docs.qorechain.io/dashboard/explorer/ .
- The dashboard faucet redirects unauthenticated users to sign-in. Its docs say sign-in is required and a claim pays 100 testnet QOR. The SDK's `requestFaucet` has no preset URL; it only posts to a caller-supplied URL. No unauthenticated plain HTTP faucet was identified. Source: https://docs.qorechain.io/dashboard/faucet/ and installed SDK `src/faucet.ts` in `dist/index.js`.
- Live status on 2026-12-02: all four accounts had 0 uqor, no ML-DSA key, no KEM key. Offline QoreSeal ML-KEM seal/open/re-share passes; testnet transactions await Lab funding.

## `@qorechain/qoreseal` — browser ML-KEM-1024 envelopes

Sources: `README.md`, `dist/envelope-BVh3J8rX.d.ts`, `dist/card-KIulqaYI.d.ts`, `dist/index.d.ts`, `dist/network.d.ts`.

- `generateSealKeys(): SealKeyPair` creates random 32-byte seed, ML-KEM-1024 public/secret keys, and X25519 public/secret keys. `deriveSealKeys({ mnemonic, passphrase?, index? }): SealKeyPair` re-derives them; `sealSeedFromMnemonic(...)` and `sealKeysFromSeed(seed: Uint8Array)` are lower-level options. ML-KEM public key is 1568 bytes, secret key 3168; ciphertext is 1568.
  Usage: `const keys = generateSealKeys();` / `const keys = deriveSealKeys({ mnemonic, index: 0 });` Keep seed and secret keys in the client only.
- `recipientOf(keys): SealRecipient`; `seal({ chainId, purpose, recipients, plaintext, aad?, mode?, anonymous? }): Uint8Array`; `open({ chainId, purpose, envelope, keys, aad? }): Uint8Array`. Default mode is `hybrid` (ML-KEM-1024 + X25519); explicit `mode: 'mlkem'` uses the registered ML-KEM key alone. AAD and purpose must match when opening.
  Usage: `const envelope = seal({ chainId: 'qorechain-diana', purpose: 'sokham-record', recipients: [recipientOf(keys)], plaintext });` / `const bytes = open({ chainId: 'qorechain-diana', purpose: 'sokham-record', envelope, keys });` Both run in browser code.
- `envelopeToText(envelope): string` and `envelopeFromText(text): Uint8Array` serialize as `qoreseal:` plus base64url; `parseEnvelope(envelope)` inspects metadata without decrypting.
  Usage: `const stored = envelopeToText(envelope);` / `const bytes = envelopeFromText(stored);` Only the serialized ciphertext is stored server-side.
- `buildRegisterKemKeyMessage({ sender, mlkemPublicKey }): { typeUrl, value: Uint8Array }` uses `/qorechain.pqc.v1.MsgRegisterKEMKey`, algorithm id **2**. `buildRemoveKemKeyMessage({ sender })` uses `/qorechain.pqc.v1.MsgRemoveKEMKey`. Registration replaces the prior single key; it is a **native-lane hybrid-signed transaction**, not an EVM transaction. There is no separate KEM proof of possession; the hybrid transaction authenticates registration.
  Usage: `const message = buildRegisterKemKeyMessage({ sender: account.cosmos, mlkemPublicKey: keys.mlkemPublicKey });` / broadcast that `Any` with the account's native hybrid signer; never send the secret key.
- Network entry point `@qorechain/qoreseal/network`: `fetchKemKey({ rest, address, fetch? }): Promise<KemKeyStatus>` (`registered`, `publicKey?`, etc.), `fetchMlkemPublicKey({ rest, address }): Promise<Uint8Array>`, `resolveRecipient({ rest, chainId, address, card?, mode? }): Promise<SealRecipient>`, `sealToAddresses({ rest, chainId, purpose, recipients: [{address, card?}], plaintext, aad?, mode? }): Promise<Uint8Array>`. Registry read is `GET /qorechain/pqc/v1/kem/{address}` and accepts `qor1` or `0x`.
  Usage: `const key = await fetchMlkemPublicKey({ rest, address });` / `const envelope = await sealToAddresses({ rest, chainId, purpose, mode: 'mlkem', recipients: [{ address }], plaintext });` Call sealing in the browser, using a browser-reachable REST proxy.
- For **hybrid** envelopes: `recipientCardFields({ chainId, address, keys, issuedAt? })`, `signRecipientCard({ chainId, address, keys, classicalKey, pqKey, issuedAt? }): RecipientCard`, and `verifyRecipientCard({ card, chainId, address?, pqPublicKey, mlkemPublicKey }): SealRecipient`. The card's ML-DSA-87 plus classical signature binds its X25519 public key and SHA3 hash of the registered ML-KEM key to the account; the verifier checks both on-chain keys. `resolveRecipient` requires this card in default hybrid mode.
  Usage: `const card = signRecipientCard({ chainId, address, keys, classicalKey, pqKey });` / `const recipient = verifyRecipientCard({ card, chainId, address, pqPublicKey, mlkemPublicKey });` Do not substitute an unsigned X25519 key.

## `@qorechain/qoresign` — ML-DSA-87 account binding and offline signing

Sources: `README.md`, `dist/index.d.ts`, `dist/message-ITR1vTTV.d.ts`, `dist/network.d.ts`.

- `deriveClassicalKey({ mnemonic, type?, index?, path?, passphrase? }): ClassicalKey`; use `type: 'eth_secp256k1'` for unified coin-60 accounts. `addressFromPublicKey(publicKey, type)` returns `{ bech32, hex, bytes }`. `deriveCanonicalPqKey({ mnemonic, address }): PqKeyPair` derives an **address-bound** ML-DSA-87 key. Algorithm id **1**; public key 2592 bytes, signature 4627 bytes.
  Usage: `const classical = deriveClassicalKey({ mnemonic, type: 'eth_secp256k1', index });` / `const pqKey = deriveCanonicalPqKey({ mnemonic, address: account.cosmos });` The SDK's `deriveUnifiedAccount` supplies equivalent keys for the demo.
- `proofOfPossessionMessage({ chainId, account, publicKey, algorithmId? }): Uint8Array`, `signProofOfPossession({ chainId, account, pqKey, hedged? }): Uint8Array`, `buildRegisterPqKeyMessage({ chainId, account, pqKey, classicalPublicKey, hedged? }): AnyMessage`. The message type is `/qorechain.pqc.v1.MsgRegisterPQCKeyV2`; it contains an ML-DSA proof over `qorechain-pqc-pop-v1|chainId|1|qor1-account|lowercase-hex-public-key` and the classical compressed pubkey. Its containing transaction is **classical-only bootstrap**; subsequent transactions are hybrid.
  Usage: `const proof = signProofOfPossession({ chainId, account: address, pqKey });` / `const msg = buildRegisterPqKeyMessage({ chainId, account: address, pqKey, classicalPublicKey: classical.publicKey });` Do not confuse this signing-key binding with KEM-key registration.
- `signHybrid({ chainId, accountNumber, bodyBytes, authInfoBytes, classicalKey, pqKey?, mode?, signBytesVersion?, includePublicKey?, hedged? }): SignedTx` returns `txBytes` for native broadcast. `@qorechain/qoresign/network` exports `resolveSignBytesVersion({ rest, chainId, ... })`, `simulateTx({ rest, txBytes, ... })`, `broadcastTx({ rest, txBytes })`, and `submitWithSignBytesFallback({ rest, chainId, sign, ... })`. Current network sign bytes should be resolved, not guessed.
  Usage: `const version = await resolveSignBytesVersion({ rest, chainId });` / `const { txBytes } = signHybrid({ chainId, accountNumber, bodyBytes, authInfoBytes, classicalKey, pqKey, signBytesVersion: version }); await broadcastTx({ rest, txBytes });` The caller must build protobuf TxBody/AuthInfo correctly.

## `@qorechain/sdk` — mnemonic, native tx, registry

Sources: `README.md`, `dist/index.d.ts` (accounts, tx client, KEM, eth-native signer declarations).

- `generateMnemonic(strength?: 128 | 256): string`; `deriveUnifiedAccount(mnemonic: string, index?: number): Promise<UnifiedAccount>` produces `cosmos`, `evm`, `privateKey`, `publicKey`, and `pqc`. Legacy `deriveNativeAccount(mnemonic, { accountIndex? })` uses coin 118 and has a **different** identity than `deriveEvmAccount(..., { accountIndex? })` on coin 60; do not mix their addresses for the same persona.
  Usage: `const mnemonic = generateMnemonic(256);` / `const account = await deriveUnifiedAccount(mnemonic, 0);` Write the phrase only to `.env`, never to output or Git.
- `createClient({ network?: 'testnet' | ..., endpoints?, chainId? })` defaults to Diana testnet; `client.connectTx(signer, { pqcKeypair? }): Promise<TxClient>`, `TxClient.signAndBroadcast(messages, fee, memo?, opts?)`. `msg.pqc.registerKemKey({ sender, publicKey })` returns an `EncodeObject`; `fetchKemKey({ rest, address })` returns `{ found, key? }`. The qoreseal builder returns pre-encoded `Any`, while SDK composer accepts a structured `publicKey` and uses the SDK registry.
  Usage: `const client = createClient({ network: 'testnet' }); const tx = await client.connectTx(signer, { pqcKeypair });` / `await tx.signAndBroadcast([msg.pqc.registerKemKey({ sender: address, publicKey: keys.mlkemPublicKey })], 'auto');` This registration is native and hybrid signed.
- `derivePqcCanonical(account: string, mnemonic: string): PqcKeypair` and `ensurePqcRegistered(tx, { pqcKeypair, rest })` provide the ordinary native secp256k1 registration path documented in the SDK README. For **unified eth-native** accounts, use the provided `account.pqc` and `EthNativeSigner`, since the classical key/address type differs.
  Usage: `const pqcKeypair = derivePqcCanonical(address, mnemonic);` / `await ensurePqcRegistered(tx, { pqcKeypair, rest });` Check on-chain status first; registration of a different key is rejected.
- `EthNativeSigner(account: UnifiedAccount, { rest?, registry?, ... })`; `.signAndBroadcast(transport: EthBroadcaster, { chainId, accountNumber, sequence, messages, fee, memo?, ... })` signs **native** messages with secp256k1 + ML-DSA-87 and broadcasts. `signHybridEth({ account, chainId, accountNumber, sequence, messages, fee, signBytesVersion, encodeMessage? })` is the lower-level signed TxRaw path. `resolveSignBytesVersion({ chainId, rest })` reads the network feature or upgrade status. A transport with `broadcastTx(txBytes)` is required.
  Usage: `const signer = new EthNativeSigner(account, { rest });` / `const result = await signer.signAndBroadcast(transport, { chainId, accountNumber, sequence, messages, fee });` Register the ML-DSA key first (or explicitly use a documented bootstrap path), then send KEM/grant messages. Account number, sequence, fees and transport must come from the network.

## `@qorechain/pqc` — fallback primitives, no envelope or registry

Sources: `README.md`, `src/index.d.ts`, `src/index.js`.

- `mlkem1024.keygen(seed?: Uint8Array): { publicKey, secretKey }`; `.encapsulate(publicKey): { cipherText, sharedSecret }`; `.decapsulate(secretKey, cipherText): Uint8Array`. Aliased by `mlkem` (default L5). These encapsulate a key, **not** a medical record: an AEAD and envelope format are still needed. Prefer QoreSeal.
  Usage: `const { publicKey, secretKey } = mlkem1024.keygen();` / `const { cipherText, sharedSecret } = mlkem1024.encapsulate(publicKey); const same = mlkem1024.decapsulate(secretKey, cipherText);`
- `mldsa87.keygen(seed?)`, `.sign(secretKey, message, { hedged? })`, `.verify(publicKey, message, signature): boolean`; `mldsa` aliases ML-DSA-87. `hybridSignBytesV2(chainId, bodyWithoutPqcExt, authInfoBytes)` is the chain-bound framing; `hybridSignBytes(version, chainId, b0, auth)` requires explicit version.
  Usage: `const sig = mldsa87.sign(secretKey, message);` / `const valid = mldsa87.verify(publicKey, message, sig);` Use QoreSign/SDK for transaction assembly.

## `@qorechain/wallet-adapter` — QoreX in the browser

Sources: `README.md` (QoreX section and EVM-window section), `src/index.d.ts`, `src/qorex.js`.

- `getQorexNative(): QorexNativeProvider | undefined` reads `window.qorex.native`; `hasQorexSignAndBroadcast(provider?): boolean`; `connectQorex({ chainId, provider? }): Promise<QorexNativeProvider>` calls `enable(chainId)`. QoreX extension >=0.3.5 or app >=1.1.5 is required, but feature-detect. The active wallet network must already be Diana; a dApp cannot switch it. The typed native provider declares `enable` and `signAndBroadcast`, **no get-address method**.
  Usage: `if (!hasQorexSignAndBroadcast()) throw new Error('Install/update QoreX');` / `const provider = await connectQorex({ chainId: 'qorechain-diana' });` Patient address must be obtained by a confirmed wallet API or entered in UI until one is found.
- `qorexSignAndBroadcast({ chainId, messages: [{ typeUrl, value }], memo?, gasLimit?, provider? }): Promise<{ txHash, code, height?, shield? }>` accepts **protobuf bytes** (`Uint8Array`, array, or base64), 1–32 messages, gas 100k–5M. It builds/signs/broadcasts; `isQorexRejection(err)` identifies user refusal. `code === 0` means delivered.
  Usage: `const result = await qorexSignAndBroadcast({ chainId, messages: [{ typeUrl, value: encodedBytes }] });` / `if (result.code !== 0) throw new Error('Chain rejected transaction');` Never pass a plain object as message value.
- `openEvmWindowMsg({ sender, blocks, maxTxs, maxValue, ...scope? })` composes a native message for an EVM authorization window, but **QoreX rejects this message from dApps**. It also rejects `MsgRegisterKEMKey`, `MsgRemoveKEMKey`, all PQC key-management, and account-authority messages. QoreX handles its own ML-DSA key registration on first use. Wallet UI or a separate authorized signer is required to register the patient's KEM key or open the patient's EVM window.
  Usage: `const msg = openEvmWindowMsg({ sender, blocks: 600, maxTxs: 5, maxValue: '10000000' });` / submit it from a Node-owned account via native hybrid signing, **not** via `qorexSignAndBroadcast`.

## EVM deployment and `pqcVerify` precompile

Source: installed transitive `app/node_modules/@qorechain/sdk/node_modules/@qorechain/evm@0.14.0/{README.md,dist/index.d.ts}`. Add `@qorechain/evm` and `viem` as direct dependencies in Phase 2 if using these imports.

- `qorechainTestnet` is the viem chain definition for EVM chain id **9800** and RPC `https://evm-testnet.qore.host`. `createEvmClient({ rpcUrl?, endpoints?, chainId?: number }): Promise<EvmClient>` returns `.publicClient` and `.getWalletClient(account)`. `evmAccountFromPrivateKey(privateKey: Hex)` creates a viem account; `deployContract(walletClient, { abi, bytecode, args? }): Promise<Hash>` submits creation bytecode.
  Usage: `const evm = await createEvmClient({ rpcUrl, chainId: 9800 }); const wallet = evm.getWalletClient(evmAccountFromPrivateKey(account.privateKey));` / `const hash = await deployContract(wallet, { abi, bytecode });` Read the receipt for deployed address. **Before deploy**, register the account's ML-DSA-87 key and open an EVM window from the native lane; opening advances the EVM nonce, so fetch nonce afterward. The window's `maxValue` covers value plus max fees.
- `PRECOMPILE_ADDRESSES.pqcVerify = 0x0000000000000000000000000000000000000A01`; `IQORE_PQC_ABI` declares Solidity-compatible `pqcVerify(bytes pubkey, bytes signature, bytes message) external view returns (bool valid)`. `precompiles.pqcVerify(publicClient, { pubkey, signature, message }): Promise<boolean>` makes an `eth_call`. It checks an **ML-DSA signature**, not KEM encryption. From Solidity use an interface call to `0x...0A01` with ABI-encoded three `bytes` arguments, check the returned bool (and handle a failed call).
  Usage: `const valid = await precompiles.pqcVerify(evm.publicClient, { pubkey: hexPub, signature: hexSig, message: hexMessage });` / in Solidity: `bool valid = IQorePQC(0x0000000000000000000000000000000000000A01).pqcVerify(pubkey, signature, message);` The installed README says testnet lists 0A01 active; verify against the live node before relying on it.

## Template check and gaps

`npx create-qorechain-dapp --help` lists `evm-solidity`, `fullstack-web`, `rollup-app`, `foundry`, `hardhat`, `viem-wagmi`, and `cosmwasm`. Ran `npx --yes create-qorechain-dapp app --template fullstack-web --network testnet --package-manager npm --yes`. It scaffolds a **minimal Vite + React** balance/tokenomics app, not a server or API route; Phase 4 must add ciphertext-only storage API. The generated `.env.example` incorrectly contained localhost values despite `--network testnet`; corrected it. Generated README said pnpm despite the npm option; corrected run instructions.

Critical design gap: a QoreX-connected patient cannot have the dApp register a QoreSeal key via the documented QoreX transaction API, and QoreX does not expose the mnemonic or ML-DSA key to derive/sign a recipient card. Do not fake this. Phase 3/4 need a wallet-supported KEM registration flow, a separately controlled patient demo account, or a clearly labeled app-level key-registry fallback with explicit user authorization. Default QoreSeal `hybrid` also requires a signed recipient card; explicit `mlkem` mode works with the registered key alone and still uses ML-KEM-1024. An on-chain KEM key is public; its secret and all plaintext stay client-side. Revocation cannot erase already decrypted copies.

The five package installs produced npm audit warnings (15 total, including 9 high) and engine warnings when the shell selected `/usr/local/bin/node` v20.15.1 inside `app/`. Node 22 is available at `/opt/homebrew/opt/node@22/bin/node`; use that for build/scripts. `qoreseal@0.1.0` installs its own `qoresign@0.1.0` alongside the requested top-level `qoresign@0.2.0`; check card interoperability before relying on it. The starter build succeeds but bundles about 2.95 MB of JavaScript from the SDK import, so code splitting is desirable for the final UI. No npm audit fix was applied without assessing breaking changes.
