# Q-Day drill

A small public service that lets anyone run Holdfast's Q-Day scenario on chain with one click and no wallet.
The demo keys live on the server; the browser only ever gets transaction hashes and explorer links.
The app's `#live` page ("Watch the live demo") calls it when the app is built with `VITE_DRILL_URL`, and fills in each step from the stream as it happens.

One drill, on a dedicated drill vault:

| # | Step | Sent by | Expected on chain |
|---|------|---------|-------------------|
| 1 | Thief (holding the owner key) pays a stranger | owner key | `Held`: waits out the recall window |
| 2 | Bill-pay agent pays a prompt-injected invoice to an unverified address | agent session key | `AgentHeld`: never auto-releases |
| 3 | Thief loosens settings (huge instant cap, recovery address to itself) | owner key | `SettingsQueued`, not applied |
| 4 | Guardian cancels everything and freezes, one Lamport signature | drill relayer | `GuardianCancelAll`, frozen, session killed |
| 5 | Thief tries to unfreeze alone, replaying the guardian's public signature | owner key, fixed gas | **reverted** tx (`BadGuardianSig`), still frozen |
| 6 | Reset: owner + guardian unfreeze; owner re-arms the agent session | drill relayer | `Unfrozen`, `SessionGranted` |

The guardian's one-time Lamport keys come from `DRILL_GUARDIAN_SEED` (`seed_{n+1} = keccak256(seed_n)`, same as
the app). Each drill uses two (cancel, unfreeze). The current index is kept in `state.json` and checked against
the vault's `guardianPkHash` on every run, so a crash between a tx and the file write repairs itself.

A re-armed agent session only starts one recall window after it is granted (the vault's rule against a thief
granting itself a session). So a drill started soon after the previous one first waits up to
`DRILL_RECALL_WINDOW` seconds; the stream says so (`{"type":"wait"}`), and `/drill/status` shows `readyInSeconds`.

## Run it

```
cd drill
npm install
cp .env.example .env        # fill in the three keys, RPC, chain, explorer
node setup.mjs              # once: creates the drill vault, deposits, grants the agent session
node server.mjs             # :8790
```

`setup.mjs` is safe to re-run (it only does what's missing). `node setup.mjs --new` makes a fresh vault and moves
to an unused guardian key.

Gas: the owner, the agent and the relayer (defaults to the agent key) need tQDAY. tUSD8: the owner needs
`DRILL_DEPOSIT` (1.0) once; the drill never spends it, every payment is cancelled.
The drill vault doesn't need `registry.setVault` (nothing in the drill uses the instant lane).

Contract ABIs are read at startup from `ABI_DIR` (default `../app/src/abi`). The agent-session calls
(`grantSession`, `executeSession`) build their EIP-712 types from those ABIs in `session.mjs`, so new fields such as
`invoiceHash` or a payee list are picked up; a field the drill doesn't know fails with its name. `/drill/status`
reports `abiWarning` if the ABI doesn't match the deployed vault.

## API

`POST /drill/run` runs one drill.
- Plain: returns the whole run as JSON when finished (about 10-20 s on Aevum, plus any session wait).
- Streamed: `POST /drill/run?stream=1` (or `Accept: application/x-ndjson`) returns one JSON object per line:
  `{"type":"wait","seconds":9,...}`, `{"type":"start",...}`, `{"type":"step","step":{...}}` x7, then
  `{"type":"done","run":{...}}` or `{"type":"error",...}`.
- `409` while another drill runs (one at a time), `429` over the per-IP limit (`DRILL_RATE` per
  `DRILL_RATE_WINDOW_SEC`, default 3 per 10 min; set `TRUST_PROXY=1` behind a hosting proxy).

Each step: `{ n, name, txHash, explorerUrl, status: "success"|"reverted", actor, outcome, ok, event?, revertReason? }`.

`GET /drill/status`: vault, balance, `frozen`, `busy` (+ steps so far), `readyInSeconds`, guardian key index,
run count, last run, rate limit. `GET /health`.

CORS is open (`CORS_ORIGIN` to narrow it).

## Test locally

```
node local-test.mjs
```

Starts anvil on :8546, deploys `Deploy.s.sol` + `Seed.s.sol` from a temp copy of `contracts/` (nothing in the repo is
written), sets up a drill vault with a 10 s window, starts the server on :8791 and runs two drills back to back
(first streamed, with a concurrent request refused 409; second plain JSON), then checks `/drill/status`.
