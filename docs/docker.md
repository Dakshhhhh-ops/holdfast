# Running Holdfast with Docker

One image holds the whole application: Foundry (forge, cast, anvil), the compiled contracts with pinned libraries (forge-std v1.17.0, OpenZeppelin v5.1.0, Shanghai EVM), the relayer and the app. You need Docker (Docker Desktop on Windows or macOS). No keys, no Foundry, no Node.

## For judges: three commands

```sh
git clone <this repo> holdfast && cd holdfast
docker compose up --build
# then open http://localhost:8080/#demo in a browser (a phone-sized window looks best)
```

The first build takes a few minutes (it downloads Node packages and the Solidity compiler). When the log shows `relayer ... on :8787` and the app's `Local: http://localhost:8080/`, open the Demo tab and press the buttons from top to bottom. Each one sends a real transaction to the local chain and puts its hash in the proof strip.

Stop with Ctrl+C. `docker compose down -v` removes the containers and the shared volume.

## What `docker compose up` runs

| Service | What it does | Port on your machine |
|---|---|---|
| `anvil` | Local chain, Shanghai hardfork, chain id 31337 | 8545 (the browser reads the chain here) |
| `deploy` | One-shot: makes fresh throwaway keys, funds them on anvil, runs `forge script Deploy` and `Seed` with the mock tUSD8, writes the app config with `scripts/deployments.mjs`, and builds the app with the generated addresses. Exits when done. | none |
| `relayer` | `relayer/server.js` with the throwaway relayer key; pays gas for the app's signed calls | 8787 |
| `app` | `vite preview` serving the built app | 8080 |

Every `up` starts a fresh chain and a fresh deployment with new keys, so a browser that has an older vault open simply starts over (the app keys its saved state by vault address). The throwaway keys are in the `shared` volume (`/shared/keys.env`); they only ever hold anvil money.

If a port is taken, pick others: `APP_PORT=9080 RELAYER_PORT=9787 RPC_PORT=9545 docker compose up --build`. The app is rebuilt with the matching URLs.

## Aevum testnet instead

This mode starts no chain and deploys nothing. It serves the app against the contracts already listed in `app/src/deployments.json` (written by `node scripts/deploy-aevum.mjs`) and runs the relayer with your funded key.

```sh
RELAYER_PK=0x... docker compose --profile testnet up --build app-testnet
# open http://localhost:8081/#demo
```

`RELAYER_PK` can also come from the root `.env`, which Compose reads for variable substitution only; the `.env` file itself is never copied into the image (see `.dockerignore`). To prefill the seeded demo owner and guardian in a fresh browser, also set `VITE_DEMO_OWNER_PK`, `VITE_DEMO_GUARDIAN_SEED` and `VITE_DEMO_OWNER_RECOVERY_SEED`, as in [setup.md](setup.md). The relayer listens on 8788 and the app on 8081 (`TESTNET_RELAYER_PORT`, `TESTNET_APP_PORT`), so this can run next to the local stack. `app/src/deployments.json` is mounted from the repo, so a redeploy needs only a restart, not a rebuild.

## Image

Built from `node:24-bookworm-slim`, with the `forge`, `cast` and `anvil` binaries copied from `ghcr.io/foundry-rs/foundry:v1.10.1`. Override with `--build-arg FOUNDRY_IMAGE=...`, `FORGE_STD_VERSION=...`, `OZ_VERSION=...`.
