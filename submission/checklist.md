# Submission checklist: Aevum Builder Challenge #1

Deadline: 11 Dec 2026, 08:00 UTC. Submissions are final at the deadline.

Sources:
- [A] CompeteHub listing: https://www.competehub.dev/en/competitions/dorahacksqday
- [B] Holdfast SPEC.md (judging notes copied from the hackathon page)
- [C] DoraHacks hackathon page https://dorahacks.io/hackathon/qday (blocks automated fetches; items marked [C] must be checked by hand)

## Required

| # | Requirement | Status | Source |
|---|---|---|---|
| 1 | Public GitHub repo with clean, readable code (github.com/Dakshhhhh-ops/holdfast set to public) | TODO | [A] |
| 2 | Contracts deployed and running on Aevum testnet, test tokens only (tUSD8) | TODO | [A] |
| 3 | Evidence of using QDay / Aevum infrastructure: smart contracts on Aevum; listing names ERC-8004 as an example | TODO | [A] |
| 4 | Verified contract source on the Aevum explorer (registry, factory, vault, token if ours) | TODO | [A] ("verified source code") |
| 5 | Working demo: hosted app URL, prototype, or a Docker image that runs the app logic | TODO | [A] |
| 6 | Complete application flow: contract + interface/script + verified source + demo | TODO | [A] |
| 7 | Video pitch and demo (length rule not found; check [C]) | TODO | [A] |
| 8 | Project documentation covering the app, system architecture, workflows and technologies (README + docs/) | TODO | [A] |
| 9 | Proof of live execution: tx hashes, explorer links, visible state changes, in the BUIDL page and video | TODO | [B] |
| 10 | All code written during the build window (from 3 Nov 2026) | TODO | [A] |
| 11 | Team of 1 to 4 people, all listed on the BUIDL | TODO | [A] |
| 12 | BUIDL created on DoraHacks and submitted to the qday hackathon before the deadline | TODO | [A], [C] |

## Judging criteria to cover in the BUIDL and video

User experience, demo clarity, documentation, innovation, technical quality, real-world utility, safety, ecosystem contribution [A]. SPEC.md also lists proof of live execution [B].

| Item | Status |
|---|---|
| BUIDL text filled from submission/buidl.md, all TODOs replaced | TODO |
| Contract addresses pasted into BUIDL, README and video description | TODO |
| Tx hash table in BUIDL filled for all 5 demo steps | TODO |
| Video uploaded, link in BUIDL | TODO |
| Demo URL live and tested on a phone | TODO |
| `forge test` passes on a clean clone | TODO |
| No secrets in repo (.env ignored, relayer key not committed) | TODO |
| Throwaway owner key used in the video holds nothing outside testnet | TODO |

## Open questions (check on the DoraHacks page by hand)

- Video length limit, and whether YouTube is the required host. [C]
- Whether ERC-8004 use is required or just an example. [A] lists it as "such as". Holdfast does not use ERC-8004 today.
- Whether "verified source code" means explorer verification or just public source. Plan for explorer verification.
- Exact dates for judging and demo day. [A] lists the stages without dates.
