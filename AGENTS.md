# Instructions for coding agents

Read `PLAN.md` first. Deadline is hard; prefer working and simple over complete.

Rules:
- Never invent QoreChain APIs. Read the actual package source/README in `node_modules/@qorechain/*` (or docs.qorechain.io) and record what you learned in `NOTES.md`.
- Use npm (not pnpm/yarn). Node 22: prefix commands with PATH=/opt/homebrew/opt/node@22/bin:$PATH.
- Secrets only in `.env` (gitignored). Never print or commit private keys/mnemonics. Keep `.env.example` updated.
- All encryption/decryption happens client-side. Server and chain only see ciphertext and hashes.
- Do NOT run git commands that write (.git is read-only for you). The supervisor commits.
- If something requires a human (faucet captcha, browser wallet, funding), stop and say exactly what is needed.
- End every run with a short report: what's done, commands to verify, blockers, next step. Keep it under 25 lines.
