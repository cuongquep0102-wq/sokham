# SoKham threat model

This describes the [current four-persona Diana testnet demo](README.md), not a production medical system. The browser UI uses QoreSeal hybrid ML-KEM-1024 + X25519 envelopes. The separate [CLI e2e](scripts/e2e.ts) exercises ML-KEM-only envelopes. In both flows, encryption and decryption happen in the client. The local server signs transactions and cards, and stores ciphertext.

## Assets and actors

| Asset | Where it lives | Why it matters |
| --- | --- | --- |
| Lab result plaintext | Browser during creation, opening, and sharing | Long-lived health privacy |
| Seal seed and ML-KEM/X25519 secret keys | Browser localStorage and browser memory | Decrypts envelopes addressed to that persona |
| Demo transaction mnemonic and derived classical/ML-DSA keys | Root `.env` and local signer process | Controls all four demo chain identities and signs recipient cards |
| ML-KEM and ML-DSA public keys | QoreChain registry | Authoritative public keys for recipient checks |
| Signed recipient cards | Local server files and browser reads | Binds an X25519 public key and ML-KEM key to a chain address |
| Ciphertext envelopes and timeline metadata | Local server files | Availability, sharing state, full envelope hashes |
| Native transaction memos and receipts | QoreChain | Public add/grant/revoke evidence; memo contains a 16-hex-character SHA-256 prefix |

Diag Lab creates a result; Lan is the intended patient recipient and grants access; Dr. Minh is the authorized doctor; Dr. Khoa is the negative access test. A storage attacker can read or alter local files. A network or server attacker can alter API responses. A future quantum-capable attacker may archive ciphertext and public chain data now. A compromised browser or signer process is a stronger adversary with access to secrets in that component.

## Trust boundaries

1. **Browser ↔ local API:** The browser sends only ciphertext envelopes, their hashes, persona identifiers, and public key fields. Seal secrets and plaintext stay client-side. The API is bound to localhost and restricts browser origins, but it has no real user authentication; it is a demo service.
2. **Local API ↔ QoreChain:** The signer derives all four demo accounts from one mnemonic. It registers public keys and sends native transactions. It proxies registry and transaction reads to the Diana REST endpoint. The chain validates signatures and ordering, but the server controls its own timeline file.
3. **Browser ↔ registry/card:** The browser obtains on-chain ML-KEM and ML-DSA public keys through the API and verifies the recipient card against both before each hybrid seal. This relies on an honest chain view and uncompromised account signing keys. The card's X25519 key is supplied by the browser that owns the seal seed and is signed by the local account signer.
4. **Browser storage:** All demo personas use separate localStorage seeds in the same browser profile. This is convenient for a demo and does not isolate real users from one another.

## Threats and current mitigations

| Threat | Current defense and remaining exposure |
| --- | --- |
| Harvest-now-decrypt-later adversary records ciphertext today and gets a quantum computer later | QoreSeal's browser flow uses ML-KEM-1024 plus X25519; breaking X25519 alone does not reveal a correctly formed hybrid envelope. The design depends on the continued security of ML-KEM-1024 and the QoreSeal implementation. Plaintext leaked from an endpoint remains exposed. |
| Malicious or compromised server/storage reads records | The API stores serialized QoreSeal ciphertext, not plaintext or seal secrets. The Attacker view shows the blobs and public memos and tries a fresh, non-recipient key. A server can still delete or withhold files, alter the local timeline, and attempt to replay or substitute data. The UI's “Verify on-chain” checklist compares the fetched envelope's full SHA-256 with the server's full hash and the on-chain **64-bit prefix**; the full hash is not independently committed on-chain. This is integrity evidence, not complete protection against a malicious server. |
| Unauthorized doctor requests a result | A doctor without an addressed envelope cannot open it with their own seal key. Dr. Khoa's UI attempt shows ciphertext and “Cannot decrypt — not a recipient.” The demo API exposes blobs, so confidentiality rests on envelope encryption rather than API access control. |
| Key substitution in a recipient card or registry response | Before each browser seal, the UI fetches the registry ML-KEM key, the account ML-DSA key, and the card, then calls `verifyRecipientCard`. The attack toggle mutates the card's X25519 field and sealing is refused. A compromised signer that controls the account keys and registry transactions could sign a new valid-looking card or register another KEM key; this demo does not defeat that adversary. |
| Replay of an old transaction or card | Native account sequence numbers and chain signing prevent replay of the same transaction bytes. Recipient cards are bound to chain ID, address, and public keys, and checked against current registry keys. The application has no independent nonce or expiry policy for add/grant/revoke events; the local timeline and UI derive state from event order, so a malicious local server can misrepresent that order. |
| Revoked doctor retains access | Revocation sends a hybrid-signed anchor and disables future reads in this UI. It cannot erase plaintext already viewed, a copied ciphertext envelope, or a doctor's existing decryption key. The shared blob remains stored. |
| Compromised browser or malicious extension | The attacker can read localStorage seal seeds or plaintext and can trigger actions in the demo. Client-side encryption cannot protect a compromised client. The demo has no hardware-backed key storage, multi-device recovery, or browser isolation between personas. |
| Compromised signer service or stolen `.env` mnemonic | The attacker can act as all demo chain personas, register or rotate public keys, sign cards, and create anchors. The signer does not receive seal secrets through its intended API, so stealing only the signer mnemonic does not directly decrypt existing envelopes. This is a major custody and authorization limitation. |

## Out of scope

Production identity proofing, real patient consent, healthcare compliance, availability guarantees, authenticated multi-user APIs, secure key recovery, trusted device isolation, formal verification of QoreSeal or the chain, and confidential metadata are outside this hackathon demo. Public addresses, record IDs, operation types, recipients, timestamps, and memo hash prefixes can reveal relationships even when the medical result is encrypted.

## Future work

- Let each real user's QoreX wallet perform KEM registration, card signing, and hybrid transactions once QoreX permits those dApp actions; remove the shared local signer.
- Move ciphertext blobs to content-addressed IPFS or Arweave storage, with a full on-chain commitment and authenticated retrieval.
- Use proxy re-encryption or a fresh-key sharing design with explicit access epochs and key rotation; document precisely what revocation can and cannot guarantee.
- Add an EVM registry whose authorization checks registered ML-DSA keys with the `pqcVerify` precompile, if a contract is warranted. The current implementation has no EVM contract or precompile call.
- Add key rotation, recovery, and multi-device migration that do not silently accept substituted recipient keys.
