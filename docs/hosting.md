# Hosting

The app is a static Vite build on GitHub Pages. The relayer and the drill are small Node HTTP services on Render's free plan, because they hold private keys in environment variables and Pages can't run a server.

| Piece | Where | URL |
|---|---|---|
| App | GitHub Pages, built by `.github/workflows/pages.yml` | https://dakshhhhh-ops.github.io/holdfast/ |
| Relayer | Render web service `holdfast-relayer` (`render.yaml`) | https://holdfast-relayer.onrender.com |
| Drill | Render web service `holdfast-drill` (`render.yaml`) | https://holdfast-drill.onrender.com |

Render adds a suffix such as `-abcd` if a service name is already taken. Use the URL the Render dashboard shows.

## Before you start

- `app/src/deployments.json` on `main` must hold the testnet addresses (rpc, chainId, vault, registry, factory, tUSD8). With the empty placeholder the site loads but says "Not connected to the network yet", and the drill refuses to start.
- A relayer key funded with tQDAY, and the drill keys (`DRILL_OWNER_PK`, `DRILL_AGENT_PK`, `DRILL_GUARDIAN_SEED`, see `drill/.env.example`).
- `gh` logged in as the repo owner (`gh auth status`).

## 1. Relayer and drill on Render

1. Sign in at https://dashboard.render.com with GitHub and give Render access to `Dakshhhhh-ops/holdfast`.
2. New → Blueprint → pick `Dakshhhhh-ops/holdfast`, branch `main`. Render reads `render.yaml` and lists both services.
3. It asks for every `sync: false` value. Paste:
   - `holdfast-relayer`: `RELAYER_PK`. Leave `REGISTRY_ADDRESS` and `ALLOWED_VAULTS` empty unless you need them (the registry defaults to the one in `deployments.json`).
   - `holdfast-drill`: `DRILL_OWNER_PK`, `DRILL_AGENT_PK`, `DRILL_GUARDIAN_SEED`, and `DRILL_VAULT` (the vault `node drill/setup.mjs` made; the free plan has no disk for `state.json`). `DRILL_RELAYER_PK` and `DRILL_RECOVERY_ADDRESS` are optional.
4. Apply. Wait for both services to show "Live".
5. Check them:

   ```sh
   curl https://holdfast-relayer.onrender.com/health
   curl https://holdfast-drill.onrender.com/health
   ```

   The relayer answers with its address, chain id 44005 and the allowed selectors.

Secrets stay in Render's environment settings. They never go in the repo or in a GitHub variable.

## 2. App on GitHub Pages

Enable Pages with GitHub Actions as the source. In the browser: Settings → Pages → Build and deployment → Source: **GitHub Actions**. Or:

```sh
gh api -X POST repos/Dakshhhhh-ops/holdfast/pages -f build_type=workflow
# if Pages was already enabled with a branch source:
gh api -X PUT repos/Dakshhhhh-ops/holdfast/pages -f build_type=workflow
```

Point the app at the relayer. This is a repository **variable**, not a secret, because Vite writes it into the public bundle:

```sh
gh variable set VITE_RELAYER_URL --repo Dakshhhhh-ops/holdfast --body "https://holdfast-relayer.onrender.com"
gh variable set VITE_DRILL_URL --repo Dakshhhhh-ops/holdfast --body "https://holdfast-drill.onrender.com"
```

`VITE_DRILL_URL` powers the `#live` page ("Watch the live demo"). Without it the page links to the recorded local run instead. The drill allows any origin by default (`CORS_ORIGIN` unset), so the Pages site can call it.

(Browser: Settings → Secrets and variables → Actions → Variables → New repository variable.)

Build and deploy. The workflow runs on every push to `main` that touches `app/`, or by hand:

```sh
gh workflow run pages.yml --repo Dakshhhhh-ops/holdfast
gh run watch --repo Dakshhhhh-ops/holdfast
```

The variable is read at build time, so after changing it, run the workflow again.

Open https://dakshhhhh-ops.github.io/holdfast/ . Tabs are hash routes: `#owner`, `#guardian`, `#registry`, `#demo`. The live demo is `#live`.

## Notes

- The workflow builds with `vite build --base /holdfast/` so asset paths work under the repo subpath. Hash routing means no 404 fallback page is needed.
- The `VITE_DEMO_*` values from `docs/setup.md` are not set in CI, so a fresh browser on the Pages site gets its own new owner key. Don't add them as repo variables unless you accept that they become public in the bundle.
- The bill-pay agent's log strip (`/agent/log.jsonl`) is served only by `vite dev`; on Pages it is simply empty.
- Free Render services sleep after about 15 minutes idle and take 30 to 60 seconds to wake. Open both `/health` URLs a minute before a demo.
- The drill keeps `drill/state.json` on the service's disk. On the free plan that disk resets on every deploy and restart.
- To stop everything: suspend the two services in Render, and Settings → Pages → unpublish (or `gh api -X DELETE repos/Dakshhhhh-ops/holdfast/pages`).
