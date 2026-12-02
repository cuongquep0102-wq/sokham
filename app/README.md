# SoKham web app

Single-page React demo of post-quantum medical record sharing on QoreChain Diana testnet.

## Run

Use Node 22 and npm. From the repository root:

```sh
PATH=/opt/homebrew/opt/node@22/bin:$PATH npm install
PATH=/opt/homebrew/opt/node@22/bin:$PATH npm run dev
```

The root `dev` script runs the signer service on `127.0.0.1:8787` and Vite on `localhost:5173` together. Vite proxies `/api` to `http://localhost:8787`. If the app and server dependencies are not already installed, run `npm install` in each directory first. Set `DEMO_MNEMONIC` in the root gitignored `.env`; the server derives the four demo signing accounts from it. Never put that mnemonic or a private key in a `VITE_` variable.

To build just the web app:

```sh
cd app
PATH=/opt/homebrew/opt/node@22/bin:$PATH npm run build
```

## Demo flow

1. Select each persona and register its browser-generated ML-KEM public key with **Register my encryption key**. Registration is a native hybrid-signed transaction submitted by the local signer service. It requires funded demo accounts.
2. As **Diag Lab**, seal the preset blood test or upload a JSON/text file. The browser fetches Lan's key from the on-chain KEM registry via `/api/kem/:address`, encrypts with QoreSeal `mode: 'mlkem'`, stores the ciphertext envelope, then anchors its hash.
3. As **Lan**, open the record locally. Choose a doctor and share it. The browser decrypts Lan's envelope and re-seals a separate one to the doctor's registered key before anchoring a grant. Revoke from the record card.
4. As **Dr. Minh**, open a granted record. As **Dr. Khoa**, open a record with **NO ACCESS** to see the ciphertext preview and decryption failure. Revoked records show **Access denied**.

Every add, grant, and revoke appears in the audit timeline with its testnet explorer transaction link. The explorer may need Testnet selected for Diana transactions.

Browser seal seeds are stored in `localStorage` per persona. Clearing that storage loses access to existing records unless the seed was backed up elsewhere. This is a local demo key store, not production key management. Revocation prevents future reads through this UI; it cannot erase plaintext someone already saw or copied. The local server sees ciphertext and hashes, while encryption and decryption occur in the browser. In production, each participant would use their own wallet rather than the local demo signer.
