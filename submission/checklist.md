# Submission checklist: Aevum Builder Challenge #1

Deadline: **11 Dec 2026, 08:00 UTC (16:00 HKT). Late submissions are not accepted.** Judging 12 to 14 Dec, winners 15 Dec 06:00 UTC.

Source for every item: the organisers' starter kit, "Aevum Builder Challenge #1 Starter Guide - V2" (sections 5 to 7). Statuses were checked against the repo on 9 Dec 2026; the command or file behind each one is in the "How checked" column. Re-check anything marked TODO on the day.

Status key: **done** (checked and true now), **TODO** (ours to do), **blocked** (waiting on something outside the repo, named in the row).

## Pre-submit checklist (starter kit, section 5)

| # | Item | Status | How checked / what's left |
|---|---|---|---|
| 1 | Submitted before the deadline ("submit early; portals get slow at the end") | TODO | Paste sheet: `submission/dorahacks-form.md`. Aim for 10 Dec. |
| 2 | Repo is public and opens in a logged-out browser | done (public); TODO (logged-out check) | `gh repo view Dakshhhhh-ops/holdfast` returns `"visibility":"PUBLIC"`. Open it once in a private window before submitting. |
| 3 | No private keys, `.env` files or API keys in the repo or commit history | done, re-check after the last push | `git ls-files` lists only `.env.example` files (empty values; `relayer/.env.example` has the placeholder `0x_relayer_private_key_funded_with_tQDAY`). `git log --all --diff-filter=A --name-only` shows no `.env` ever added. `git log --all -p` searched for key-like names with 64-hex values, hard-coded `privateKeyToAccount('0x…')`, mnemonics and the anvil default key: no hits. The only 64-hex "seed" in history is the Lamport test vector in `contracts/test/vectors.json`. The local `.env` and `agent/.env` exist and are ignored (`git check-ignore`). Re-run these after the final commits; uncommitted work by other agents (`render.yaml`, `Dockerfile`, `drill/`) hasn't been checked in history yet. |
| 4 | README lets a stranger run the project | done, TODO (clean-clone run) | README has a Quickstart (install, `forge test`, `local-e2e`, deploy dry run, deploy) and links `docs/setup.md`. README is 155 lines / 2,424 words. `forge test` passes on the working tree: 70 passed, 0 failed (9 Dec, run with scratch `--out`). Still to do: one run from a fresh clone, plus `node scripts/local-e2e.mjs`, which I didn't run. |
| 5 | Contract/app deployed on the official testnet (Aevum, chain 44005), not another network | TODO | No `docs/deployment.md` yet, and `app/src/deployments.json` has empty addresses (`chainId: 0`). Run `node scripts/deploy-aevum.mjs` with funded keys. Blocked on faucet funds if the deployer hasn't got 5 tQDAY + 5 tUSD8 (Discord `/faucet`). |
| 6 | Demo video link works without login | TODO / optional | No video yet. Not required by the deliverables (top 5 present live), but if we add a link it must open in a private window. Plan: `submission/video-plan.md`. |
| 7 | All team members are listed and registered | TODO | `submission/buidl.md` "Team" is still TODO. Every member needs a DoraHacks account, registration for the hackathon, and a place on the BUIDL. |

## Technical deliverables (section 5)

| # | Deliverable | Status | Evidence / what's left |
|---|---|---|---|
| 8 | Open source codebase: public GitHub repo with clean, readable code | done | Public repo, MIT `LICENSE` at the root ("MIT License, Copyright (c) 2026 Holdfast contributors"). Uncommitted vault changes (payee-scoped sessions, invoice hash) must be committed and pushed before the deadline. |
| 9 | Aevum integration: evidence the app uses QDay infrastructure (contracts, ERC-8004, QDay dapps) | TODO (blocked on #5) | Real tUSD8 `0x4565…3483` and QDay's ERC-8004 Identity Registry `0xF45E…36Be` are wired in, but the evidence judges want is our own contract addresses and tx hashes on the Aevum explorer, which come from the deploy. Then fill the README "Proof of live execution" table and the BUIDL "What is live on Aevum" table. |
| 10 | Live deployment: a functional demo, prototype interface, or a packaged Docker image | TODO | Other agents are adding `.github/workflows/pages.yml` (static app), `render.yaml` (relayer) and `Dockerfile` + `docker-compose.yml` (local chain image). None are committed yet. Need one of: a hosted app URL that works on a phone against Aevum, or the Docker image documented in the README. |

## Documentation and presentation (section 5)

| # | Deliverable | Status | Evidence / what's left |
|---|---|---|---|
| 11 | Project documentation: problem, system architecture, core workflows, technologies | done | README (problem, "Why it survives Q-Day", "How it works" with a mermaid flow, bench, limits); `docs/architecture.md` (contracts, EIP-712 messages, sequence diagrams); `docs/setup.md`; `docs/threat-model.md` (limits, roadmap); `docs/erc8004.md`; `docs/aevum.md`. `docs/api.md` is new and uncommitted. |
| 12 | Video pitch and demo: top 5 give a 3 to 5 minute live demo on a video call | TODO (only if we're top 5) | Run sheet: `submission/live-call.md`; full script `docs/demo-script.md`. Needs a rehearsal on the Aevum deployment. |

## Rules and eligibility (section 7, section 1)

| # | Rule | Status | Evidence |
|---|---|---|---|
| 13 | All code developed in the build window (16 Nov to 11 Dec) | done | First commit 8 Dec 2026 22:09 IST; all 19 commits are from 8 to 9 Dec. |
| 14 | Smart contracts run on Aevum testnet with test tokens only | TODO (blocked on #5) | Deploy script checks the RPC is chain 44005 and uses real tUSD8. MockTUSD8 is only for local runs. |
| 15 | Solo or a team of 2 to 4 | TODO | Confirm and list the team (#7). |
| 16 | Commits by the team only, no tool attribution | done | `git log` authors: Dakshhhhh-ops only (19 commits); no `Co-authored-by` trailers; no mention of AI tools in tracked files (`git grep`). |

## Judging (100 points) and where we cover it

From the starter kit, section 6. "Where" is what a judge should open.

| Criterion | Pts | What they ask for | Where |
|---|---|---|---|
| Innovation and originality | 20 | Novel concept beyond templates; creative, non-trivial use of agents and agentic payments | README "Why it survives Q-Day"; "When the model is fooled" bench; BUIDL "The bill-pay agent and its session" |
| User experience and presentation | 15 | Intuitive UI, fast onboarding, accessible, clear status and errors on any device; clear pitch | `app/screens/`, live call, plain result cards, guardian alerts with `aria-live` |
| Technical quality and platform integration | 15 | Smart accounts, scoped sessions, budgets, expiry; well-tested; retries, idempotency, async failures | Sessions with budget, expiry, payee list, start delay; `invoiceHash` refuses duplicate bills; 70 Foundry tests; `local-e2e`; relayer waits for each receipt and refuses calls that fail estimation. Gap: no ERC-4337 smart account (reason in README / `docs/erc8004.md`). |
| Real-world utility and market potential | 15 | Validated problem, clear audience, willingness to pay, distribution plan, path to mainnet | FBI 2024 figures in README. Gap: no distribution or pricing plan written anywhere (see "Still unmet"). |
| Safety, trust and controls | 15 | Least-privilege sessions, budget caps, secure key storage, injection protection; audit trails, receipts, easy revoke/approve | Payee-scoped sessions, budget, revoke, approve-through-window, guardian cancel-all, bench result, events with invoice hash, explorer links per tx. Gap: agent key is a plain env var, not KMS or an enclave. |
| A clear, well-structured demo | 10 | Reliable, reproducible testnet demo with on-chain activity and agent execution; core flow plus failure handling in the time limit | `docs/demo-script.md` (2:55, Q-Day first, 60-second fallback); `submission/live-call.md` |
| Documentation | 10 | README with setup, architecture diagrams, API references; integrations, assumptions, limits, roadmap | README, `docs/`; API reference in `docs/api.md` (uncommitted) |

## Before submitting (our own list)

| Item | Status |
|---|---|
| Vault changes (payee-scoped sessions, `invoiceHash`) committed, tests green, pushed | TODO |
| README gas table updated to the 9 Dec numbers (262,249 / 281,757 / 668,752); README still shows the older 262,186 / 281,690 / 668,797 | TODO (README is outside `submission/`) |
| README and BUIDL describe payee-scoped sessions and invoice fingerprints the same way | TODO (BUIDL done; README to match) |
| Bench re-run on the fixed contracts; last row of the bench table updated in README, BUIDL and `agent/bench/results.md` | TODO |
| Deploy on Aevum; addresses, agentIds and tx hashes pasted into README and BUIDL | TODO |
| Agent run on Aevum: `agent/out/log.jsonl` has paid, held and refused outcomes with hashes | TODO |
| Hosted app tested on a phone, logged out | TODO |
| The owner key shown in the Q-Day beat is a throwaway testnet key | TODO (confirm after deploy) |
| No TODO left in the pasted BUIDL text | TODO |
| History secret scan re-run after the final push (#3) | TODO |

## Still unmet (needs a decision, not just time)

- **Live deployment and proof of execution.** Nothing is on Aevum yet. This is the biggest gap: the judging asks for live on-chain activity, and two deliverables depend on it.
- **Market and distribution.** The utility criterion asks about willingness to pay, a distribution plan and a path to mainnet. We have the problem and the audience, but no paragraph on who pays (for example: payee bond fees, a per-vault fee for families, or bill-pay for small firms) or how it reaches users. One short section in the README and BUIDL would cover it.
- **Secure key storage for the agent.** The criteria name KMS or enclaves; the agent key sits in `agent/.env`. Either say this plainly in limits (the session caps the damage) or add it to the roadmap.
- **Team details** for the BUIDL and DoraHacks registration.
