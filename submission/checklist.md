# Submission checklist: Aevum Builder Challenge #1

Deadline: **11 Dec 2026, 08:00 UTC (16:00 HKT). Late submissions are not accepted.** Judging 12 to 14 Dec, winners 15 Dec 06:00 UTC.

Source for every item: the organisers' starter kit, "Aevum Builder Challenge #1 Starter Guide - V2" (sections 5 to 7). Statuses were checked against the repo on 9 Dec 2026; the command or file behind each one is in the "How checked" column. Re-check anything marked TODO on the day.

Status key: **done** (checked and true now), **TODO** (ours to do), **blocked** (waiting on something outside the repo, named in the row).

## Pre-submit checklist (starter kit, section 5)

| # | Item | Status | How checked / what's left |
|---|---|---|---|
| 1 | Submitted before the deadline ("submit early; portals get slow at the end") | TODO | Paste sheet: `submission/dorahacks-form.md`. Aim for 10 Dec. |
| 2 | Repo is public and opens in a logged-out browser | done (public); TODO (logged-out check) | `gh repo view Dakshhhhh-ops/holdfast` returns `"visibility":"PUBLIC"`. Open it once in a private window before submitting. |
| 3 | No private keys, `.env` files or API keys in the repo or commit history | done, re-check after the last push | `git ls-files` lists only `.env.example` files (empty values; `relayer/.env.example` has the placeholder `0x_relayer_private_key_funded_with_tQDAY`). `git log --all --diff-filter=A --name-only` shows no `.env` ever added. `git log --all -p` searched for key-like names with 64-hex values, hard-coded `privateKeyToAccount('0x…')`, mnemonics and the anvil default key: no hits. The only 64-hex "seed" in history is the Lamport test vector in `contracts/test/vectors.json`. The local `.env` and `agent/.env` exist and are ignored (`git check-ignore`). Re-run these after the final commits, which add `render.yaml` and `.github/workflows/pages.yml` (both read before committing: no keys, only `sync: false` placeholders). |
| 4 | README lets a stranger run the project | done, TODO (clean-clone run) | README has a Quickstart (install, `forge test`, `local-e2e`, deploy dry run, deploy) and links `docs/setup.md`. README is 167 lines / 2,955 words (Quickstart starts with Docker). On 9 Dec: `forge test` 85 passed, `node scripts/local-e2e.mjs` 48/48 steps, and CI runs the contract, relayer, alerts, agent and app tests on every push from a fresh checkout. Still to do: one manual run from a fresh clone. |
| 5 | Contract/app deployed on the official testnet (Aevum, chain 44005), not another network | done | `node scripts/deploy-aevum.mjs --mock-token` on 10 Dec 2026. `docs/deployment.md` lists every contract, account and setup tx with explorer links; `app/src/deployments.json` has `chainId: 44005` and the vault `0xF8597B6B1Fdf197678E8104f18079EAB12eB55ED`. Factory `0xD9B2…2c13`, payee registry `0xbB5b…C499`, MockTUSD8 `0x0b78…6359`. Gas came from a transfer; test money is our MockTUSD8 (see #14). |
| 6 | Demo video link works without login | TODO / optional | No video yet. Not required by the deliverables (top 5 present live), but if we add a link it must open in a private window. Plan: `submission/video-plan.md`. |
| 7 | All team members are listed and registered | TODO (confirm) | `submission/buidl.md` "Team" lists Daksh (Dakshhhhh-ops). Add any teammates, and make sure every member has a DoraHacks account, is registered for the hackathon and is on the BUIDL. |

## Technical deliverables (section 5)

| # | Deliverable | Status | Evidence / what's left |
|---|---|---|---|
| 8 | Open source codebase: public GitHub repo with clean, readable code | done | Public repo, MIT `LICENSE` at the root ("MIT License, Copyright (c) 2026 Holdfast contributors"). Uncommitted vault changes (payee-scoped sessions, invoice hash) must be committed and pushed before the deadline. |
| 9 | Aevum integration: evidence the app uses QDay infrastructure (contracts, ERC-8004, QDay dapps) | done, one gap | Our contracts and txs are on the Aevum explorer (README "Proof of execution", BUIDL "What is live on Aevum"). QDay's ERC-8004 Identity Registry `0xF45E…36Be` holds the payee and agent identities (agentId 1876, tx in `docs/deployment.md`). Gap: the money is our MockTUSD8, not QDay's tUSD8 `0x4565…3483`, because its faucet needed mainnet holdings or Discord verification. The code is wired for real tUSD8; switching is a redeploy without `--mock-token`. |
| 10 | Live deployment: a functional demo, prototype interface, or a packaged Docker image | done (Docker); hosted app TODO | `Dockerfile` + `docker-compose.yml` committed. Tested 9 Dec from a clean image: `docker compose up --build` exits 0, deploy container exits 0, relayer `/health` 200, app at :8080 loads in Chromium and shows the seeded vault ($2.50) with no page errors; `find` in the image finds no `.env` or key file. README Quickstart links `docs/docker.md`. Aevum deploy done; hosted app (Pages + Render) still TODO. |

## Documentation and presentation (section 5)

| # | Deliverable | Status | Evidence / what's left |
|---|---|---|---|
| 11 | Project documentation: problem, system architecture, core workflows, technologies | done | README (problem, "Why it survives Q-Day", "How it works" with a mermaid flow, bench, limits); `docs/architecture.md` (contracts, EIP-712 messages, sequence diagrams); `docs/setup.md`; `docs/threat-model.md` (limits, roadmap); `docs/erc8004.md`; `docs/aevum.md`. `docs/api.md` is new and uncommitted. |
| 12 | Video pitch and demo: top 5 give a 3 to 5 minute live demo on a video call | TODO (only if we're top 5) | Run sheet: `submission/live-call.md`; full script `docs/demo-script.md`. Needs a rehearsal on the Aevum deployment. |

## Rules and eligibility (section 7, section 1)

| # | Rule | Status | Evidence |
|---|---|---|---|
| 13 | All code developed in the build window (16 Nov to 11 Dec) | done | First commit 8 Dec 2026 22:09 IST; all 19 commits are from 8 to 9 Dec. |
| 14 | Smart contracts run on Aevum testnet with test tokens only | done, with a caveat | Deploy script checks the RPC is chain 44005; gas is tQDAY. The test money is our own MockTUSD8 `0x0b78…6359` on Aevum (6 decimals, public mint), not QDay's tUSD8: test tokens only, but anyone can mint it, so the payee bonds on this deploy are free (README Limits says so). Real tUSD8 is a redeploy with `--mock-token` removed. |
| 15 | Solo or a team of 2 to 4 | TODO | Confirm and list the team (#7). |
| 16 | Commits by the team only, no tool attribution | done | `git log` authors: Dakshhhhh-ops only (19 commits); no `Co-authored-by` trailers; no mention of AI tools in tracked files (`git grep`). |

## Judging (100 points) and where we cover it

From the starter kit, section 6. "Where" is what a judge should open.

| Criterion | Pts | What they ask for | Where |
|---|---|---|---|
| Innovation and originality | 20 | Novel concept beyond templates; creative, non-trivial use of agents and agentic payments | README "Why it survives Q-Day"; "When the model is fooled" bench; BUIDL "The bill-pay agent and its session" |
| User experience and presentation | 15 | Intuitive UI, fast onboarding, accessible, clear status and errors on any device; clear pitch | First-visit intro (3 cards, skippable, once: `app/src/Intro.jsx`, `app/screens/e2e-intro.png`); plain tab names (My money / Guardian / Payees / Try it); "Use a test stranger" button for the 60-second pay -> held -> Undo path; every action shows Sending -> Waiting for the network -> Done / Refused / Still waiting with Check again / Try again (`useAction` in `app/src/parts.jsx`), focus moves to the result; all 43 contract errors mapped to plain sentences (`app/src/errors.js`, guarded by `cd app && npm test`); payments-paused banner when the relayer is down or low on gas; Owner and Guardian side by side at 1100 px and wider. Checked by `node scripts/local-e2e.mjs`: axe on every tab and the held / assistant / guardian-alert / frozen states at 390 and 1280 px fails the run on any serious or critical violation (0 found; 1 moderate `landmark-unique` left in the 1280 px guardian alert), keyboard-only pay -> held -> Undo (`app/screens/e2e-kbd-undone.png`), no horizontal scroll at 320 / 390 / 640 (200% zoom) / 1280 px, no animation or transition under prefers-reduced-motion. Not tested end to end: the Still waiting path and the banner (unit tests and build only). |
| Technical quality and platform integration | 15 | Smart accounts, scoped sessions, budgets, expiry; well-tested; retries, idempotency, async failures | README "The vault is the smart account" (no 4337/1271, starter-kit quote, `docs/erc8004.md` section 4); sessions with budget, expiry, payee list, start delay, revoke; `invoiceHash` refuses duplicate bills. `forge test`: 89 tests, including 7 invariants over a 21-action handler (256 x 50) and 13 fuzz tests on amount and time edges; 10 deliberate contract breaks were each caught (`docs/threat-model.md`). Relayer: outcome status (confirmed / reverted with decoded error / pending), `GET /tx/:hash`, 10-minute idempotency on `{to,data}`, network-only retries that check the signed hash before rebroadcast, `/health` with RPC and balance; `cd relayer && npm test` 10 cases against anvil. CI (`.github/workflows/ci.yml`) runs forge, relayer, agent and app tests plus the app build on every push. Slither 0.11.6 run on 9 Dec 2026: 41 results (2 high, 13 medium, 21 low, 5 informational), 0 real bugs; each one triaged in `docs/threat-model.md`. |
| Real-world utility and market potential | 15 | Validated problem, clear audience, willingness to pay, distribution plan, path to mainnet | `docs/market.md`: FBI IC3 2025 figures and a bank-precedent table (HK, SG, UK, EU), each with a primary link and date (checked 9 Dec 2026); one first audience (small businesses paying suppliers) scored against families; pricing labelled as proposals with EverSafe as the anchor; unit cost from measured gas and `eth_gasPrice` on chain 44005; bond model with options checked against the stolen-key rule (decision: no contract change now); staged distribution; mainnet checklist with status; 8 public demand signals with verbatim quotes. Telegram alerts for the guardian (`alerts/`, 4 tests in CI). Gap: no interviews yet; kit in `submission/validation-kit.md`. |
| Safety, trust and controls | 15 | Least-privilege sessions, budget caps, secure key storage, injection protection; audit trails, receipts, easy revoke/approve | Payee-scoped sessions, budget, revoke, approve-through-window, guardian cancel-all, bench result, events with invoice hash, explorer links per tx. Gap: agent key is a plain env var, not KMS or an enclave. |
| A clear, well-structured demo | 10 | Reliable, reproducible testnet demo with on-chain activity and agent execution; core flow plus failure handling in the time limit | `docs/demo-script.md` (2:55, Q-Day first, 60-second fallback); `submission/live-call.md` |
| Documentation | 10 | README with setup, architecture diagrams, API references; integrations, assumptions, limits, roadmap | README, `docs/`; API reference in `docs/api.md`, generated from the ABIs |

## Before submitting (our own list)

| Item | Status |
|---|---|
| Vault changes (payee-scoped sessions, `invoiceHash`) committed, tests green, pushed | done (56d1e6b: forge 70/70, agent tests, app build, e2e 38/38) |
| README gas table updated to the 9 Dec numbers after the trailing cap and slash change (286,841 / 279,487 / 668,774) | Done |
| README and BUIDL describe payee-scoped sessions and invoice fingerprints the same way | done (README "How it works" 4 and 5) |
| Bench re-run on the fixed contracts; last row of the bench table updated in README, BUIDL and `agent/bench/results.md` | TODO |
| Deploy on Aevum; addresses, agentIds and tx hashes pasted into README and BUIDL | done (10 Dec 2026, MockTUSD8) |
| Agent run on Aevum: `agent/out/log.jsonl` has paid, held and refused outcomes with hashes | TODO |
| Hosted app tested on a phone, logged out | TODO |
| The owner key shown in the Q-Day beat is a throwaway testnet key | TODO (confirm after deploy) |
| No TODO left in the pasted BUIDL text | TODO (Team filled; deployment table filled, check no `{...}` placeholder is left) |
| History secret scan re-run after the final push (#3) | TODO |

## Still unmet (needs a decision, not just time)

- **Live deployment and proof of execution.** Done on Aevum (10 Dec 2026) with our MockTUSD8, not QDay's tUSD8. Held, recall and guardian cancel-all are on testnet with tx links. What is left: the hosted app. Moving to real tUSD8 needs faucet money and a redeploy.
