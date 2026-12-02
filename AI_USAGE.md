# AI usage and human review

Henry chose the Encrypted Apps track and medical-record idea after scanning the project list for competitors and researching recent hackathon winners. Henry set product and track decisions and supplied the human steps the tools could not perform. The project was then built in phases under human direction and review.

| Contributor | Work in this project |
| --- | --- |
| Henry (human) | Chose the track and concept; registered for the event; obtained faucet funding; made product and track decisions; records the demo; performs final review and submission. |
| Claude Code (Anthropic) | Wrote [PLAN.md](PLAN.md) and [AGENTS.md](AGENTS.md); orchestrated and reviewed phases; independently checked the reported transactions on-chain; ran the Playwright browser test; fixed test race conditions and the funding script. |
| OpenAI Codex CLI | Implemented the QoreChain API reconnaissance and [NOTES.md](NOTES.md), signer server, scripts, browser UI, recipient cards, on-chain verification checklist, key-substitution and Attacker views, and this documentation set. |

The development workflow was: decide the architecture in `PLAN.md`; read installed QoreChain package READMEs/source and record real APIs in `NOTES.md`; implement each phase; review it; run offline checks, a live CLI testnet flow, and a Playwright UI flow. [E2E_RESULT.md](E2E_RESULT.md) preserves the CLI transaction hashes. [tests/ui.e2e.mjs](tests/ui.e2e.mjs) contains the UI assertions and [tests/shots](tests/shots) contains the captured screens. The CLI test and UI test use different envelope modes, as explained in the [README](README.md).

| Files | Origin and review status |
| --- | --- |
| `PLAN.md`, `AGENTS.md` | Claude Code drafted; Henry used them to direct the project. |
| `NOTES.md`, `server/src/`, `scripts/`, `app/src/` | Codex CLI generated and iterated; Claude Code reviewed phases; Henry retains final review. |
| `tests/ui.e2e.mjs`, `tests/shots/`, `E2E_RESULT.md` | AI-assisted test and evidence work; Claude Code ran the UI test, fixed race conditions, and checked transaction evidence. |
| `README.md`, `THREAT_MODEL.md`, `AI_USAGE.md`, `LICENSE`, `VIDEO_SCRIPT.md`, `SUBMISSION.md` | Codex CLI drafted from the implementation and recorded test result; Henry performs final review before submission. |

AI assistance did not perform event registration, faucet interaction, video recording, or final submission. The local demo uses testnet accounts and sample health data, not patient data.
