# Submission checklist: Aevum Builder Challenge #1

Deadline: 11 Dec 2026, 08:00 UTC (16:00 HKT). Submissions are final at the deadline.

Sources:
- [O] Official page: https://qday.io/builder-challenge (summarised in `docs/aevum.md`)
- [A] CompeteHub listing: https://www.competehub.dev/en/competitions/dorahacksqday
- [K] Aevum starter kit: https://github.com/qday-io/aevum-starter-kit (ERC-8004 and 4337 advice, see `docs/erc8004.md`)
- [C] DoraHacks page https://dorahacks.io/hackathon/qday (blocks automated fetches; check [C] items by hand)

## Required

| # | Requirement | Status | Source |
|---|---|---|---|
| 1 | Public GitHub repo with clean, readable code (github.com/Dakshhhhh-ops/holdfast set to public) | TODO | [O] |
| 2 | Contracts deployed on Aevum testnet; all settlement uses tUSD8 on Aevum | TODO | [O] |
| 3 | Evidence of QDay infrastructure: our contracts on Aevum, real tUSD8, links to QDay's ERC-8004 Identity Registry `0xF45E7f39Caba1d2055f613970575a7e7069636Be` | TODO | [O], [K] |
| 4 | Working demo: hosted app URL, prototype, or Docker image | TODO | [O] |
| 5 | Documentation: problem, architecture, core workflows, technologies (README + `docs/`) | TODO | [O] |
| 6 | Proof of live execution: tx hashes, explorer links, visible state changes, in README and BUIDL | TODO | [O] |
| 7 | All core building between 16 Nov and 11 Dec | TODO | [O] |
| 8 | Solo or team of 2 to 4 formed before the event, all listed on the BUIDL | TODO | [O] |
| 9 | BUIDL created on DoraHacks and submitted to the qday hackathon before the deadline | TODO | [C] |
| 10 | If top 5: at least one team member on the Demo Day call for a 3 to 5 minute live demo | TODO | [O] |

No video upload is required by the official page; the finalist round is a live call. A recorded walkthrough is optional, and only worth it if it's ready well before the deadline.

## Judging (100 points) and where we cover it

| Criterion | Points | Holdfast evidence | Where judges see it |
|---|---|---|---|
| Innovation and originality | 20 | Bond-capped instant lane; cancel-only Lamport guardian with chained one-time keys; O(1) epoch cancel; agent allowed to be fooled because the vault holds its mistakes | BUIDL "What Holdfast does", demo beats 4 and 6 |
| User experience and presentation | 15 | Phone-first app, large type, one action per screen, plain-language result cards, big Undo, one-button guardian, no gas token | Live call, `app/screens/` |
| Technical quality and platform integration | 15 | Aevum + real tUSD8, Shanghai EVM, EIP-712, Lamport on chain, 31-slot capacity buffer, QDay ERC-8004 link with checks, forge tests, browser e2e | `docs/architecture.md`, `docs/erc8004.md`, tests |
| Real-world utility | 15 | Bank-impersonation and "safe account" scams, supplier bank-change fraud, everyday bills still instant, bill-pay agent for small businesses | BUIDL "The problem", beats 1, 2, 6 |
| Safety, trust and controls | 15 | Recall window, guardian freeze, owner + guardian unfreeze, rescue only to recovery address, delayed loosening, session budget / expiry / revoke, owner approval for unverified agent payees, authorised and rate-limited relayer | `docs/threat-model.md`, beats 1, 4, 6 |
| A clear, well-structured demo | 10 | 6 beats in ~4:30, each ending on an explorer tx, two screens, 60-second fallback | `docs/demo-script.md` |
| Documentation | 10 | README, architecture, threat model, ERC-8004 note, chain facts, spec | `docs/` |

## Before submitting

| Item | Status |
|---|---|
| BUIDL text filled from `submission/buidl.md`, all TODOs replaced | TODO |
| Contract addresses and payee/agent agentIds pasted into BUIDL and README | TODO |
| Tx table filled for all 6 demo steps, each with an explorer link | TODO |
| Demo URL live and tested on a phone | TODO |
| Agent run on Aevum: `agent/out/log.jsonl` has all four outcomes with hashes | TODO |
| `forge test` passes on a clean clone | TODO |
| `node scripts/local-e2e.mjs` passes | TODO |
| No secrets in repo (`.env` ignored, relayer, owner and agent keys not committed) | TODO |
| The owner key shown on screen is a throwaway testnet key | TODO |

## Before the live call (if top 5)

| Item | Status |
|---|---|
| Rehearsed `docs/demo-script.md` end to end on Aevum, timed under 5:00 | TODO |
| Fresh payee capacity and owner cap after rehearsal (re-seed or short `CAP_WINDOW`) | TODO |
| Relayer and Ollama running, model warmed with `npm run dry-run` | TODO |
| Screen share tested with the app and terminal side by side | TODO |
| 60-second fallback rehearsed once | TODO |

## Open questions (check on the DoraHacks page by hand)

- Whether DoraHacks has a video field anyway, despite the official page not asking for one. [C]
- Exact Demo Day date and time for the finalist call. [O] gives no date.
- Whether "verified source code" on the explorer is expected. The explorer may not support verification yet (`docs/aevum.md`); link the GitHub source either way.
