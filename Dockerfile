# syntax=docker/dockerfile:1.7
# Holdfast in one image: Foundry (forge, cast, anvil) + Node 24, contracts compiled, app and relayer installed.
# docker-compose.yml runs it as anvil -> deploy (fresh throwaway keys) -> relayer -> app. See docs/docker.md.

ARG FOUNDRY_IMAGE=ghcr.io/foundry-rs/foundry:v1.10.1
FROM ${FOUNDRY_IMAGE} AS foundry

FROM node:24-bookworm-slim
ARG FORGE_STD_VERSION=v1.17.0
ARG OZ_VERSION=v5.1.0
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --from=foundry /usr/local/bin/forge /usr/local/bin/cast /usr/local/bin/anvil /usr/local/bin/
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 NPM_CONFIG_UPDATE_NOTIFIER=false
WORKDIR /holdfast

# npm deps first so code edits don't reinstall them
COPY app/package.json app/package-lock.json app/
RUN cd app && npm ci --no-audit --no-fund
COPY relayer/package.json relayer/package-lock.json relayer/
RUN cd relayer && npm ci --omit=dev --no-audit --no-fund

# Solidity libs, pinned (Aevum is Shanghai; OpenZeppelin v5.1.0 is what the tests run against)
COPY contracts/foundry.toml contracts/
RUN cd contracts && forge install foundry-rs/forge-std@${FORGE_STD_VERSION} OpenZeppelin/openzeppelin-contracts@${OZ_VERSION} --no-git

COPY contracts/src contracts/src
COPY contracts/script contracts/script
RUN cd contracts && forge build --skip test

COPY scripts scripts
COPY relayer relayer
COPY app app
# ABIs for the app and relayer, from the contracts just compiled
RUN node -e "const fs=require('fs');for(const n of ['HoldfastVault','PayeeBondRegistry','MockTUSD8','HoldfastFactory']){const {abi}=JSON.parse(fs.readFileSync('contracts/out/'+n+'.sol/'+n+'.json'));fs.writeFileSync('app/src/abi/'+n+'.json',JSON.stringify(abi,null,1)+'\n')}"

# Local mode, one-shot: fresh keys, fund, Deploy + Seed with the mock token, write the app config, build the app.
# Everything the relayer and app need lands in /shared (a compose volume).
COPY <<'EOF' /holdfast/docker/local-deploy.mjs
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
const req = createRequire('/holdfast/app/package.json')
const { generatePrivateKey, privateKeyToAddress } = req('viem/accounts')
const { keccak256, encodeAbiParameters } = req('viem')

const RPC = process.env.RPC_URL || 'http://anvil:8545'              // inside the compose network
const PUBLIC_RPC = process.env.PUBLIC_RPC_URL || 'http://localhost:8545'       // what the browser uses
const PUBLIC_RELAYER = process.env.PUBLIC_RELAYER_URL || 'http://localhost:8787'
const OUT = '/shared'
const rpc = (method, params = []) => fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).then(r => r.json())
const sleep = ms => new Promise(r => setTimeout(r, ms))
const log = s => console.log(`[deploy] ${s}`)

for (let i = 0; ; i++) { try { if ((await rpc('eth_chainId')).result) break } catch {} if (i > 100) throw new Error(`no chain at ${RPC}`); await sleep(300) }

// Throwaway keys, new every run. They only ever hold anvil money.
const K = Object.fromEntries(['DEPLOYER_PK', 'RELAYER_PK', 'OWNER_PK', 'PHARMACY_PK', 'HAULAGE_PK', 'NORTHGATE_PK', 'GUARDIAN_SEED', 'OWNER_RECOVERY_SEED', 'AGENT_PK'].map(k => [k, generatePrivateKey()]))
for (const k of ['DEPLOYER_PK', 'RELAYER_PK']) await rpc('anvil_setBalance', [privateKeyToAddress(K[k]), '0x56BC75E2D63100000']) // 100 ETH

const fenv = { ...process.env, ...K, TUSD8: '0x0000000000000000000000000000000000000000', DEPLOYMENTS_FILE: './deployments.anvil.json',
  OWNER_RECOVERY_HASH: keccak256(keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }], [K.OWNER_RECOVERY_SEED, 0n]))) }
for (const s of ['script/Deploy.s.sol:Deploy', 'script/Seed.s.sol:Seed']) {
  log(`forge script ${s}`)
  execFileSync('forge', ['script', s, '--rpc-url', RPC, '--broadcast'], { cwd: '/holdfast/contracts', env: fenv, stdio: ['ignore', 'ignore', 'inherit'] })
}
execFileSync('node', ['scripts/deployments.mjs', 'contracts/deployments.anvil.json', 'app/src/deployments.anvil.json'],
  { cwd: '/holdfast', env: { ...process.env, RPC_URL: PUBLIC_RPC, EXPLORER_URL: '', AGENT_ADDRESS: privateKeyToAddress(K.AGENT_PK) }, stdio: 'inherit' })
const D = JSON.parse(readFileSync('/holdfast/app/src/deployments.anvil.json'))

log('building the app')
mkdirSync(OUT, { recursive: true })
rmSync(`${OUT}/dist`, { recursive: true, force: true })
execFileSync('node', ['node_modules/vite/bin/vite.js', 'build', '--mode', 'anvil', '--outDir', `${OUT}/dist`, '--emptyOutDir', '--logLevel', 'warn'], { cwd: '/holdfast/app', stdio: 'inherit',
  env: { ...process.env, VITE_RELAYER_URL: PUBLIC_RELAYER, VITE_DEMO_OWNER_PK: K.OWNER_PK, VITE_DEMO_GUARDIAN_SEED: K.GUARDIAN_SEED, VITE_DEMO_OWNER_RECOVERY_SEED: K.OWNER_RECOVERY_SEED } })
writeFileSync(`${OUT}/deployments.anvil.json`, JSON.stringify(D, null, 2) + '\n')
writeFileSync(`${OUT}/relayer.env`, `RELAYER_PK=${K.RELAYER_PK}\nREGISTRY_ADDRESS=${D.registry}\n`)
// Throwaway keys, written so the agent/ scripts can be pointed at this chain. Never reuse them anywhere else.
writeFileSync(`${OUT}/keys.env`, Object.entries(K).map(([k, v]) => `${k}=${v}`).join('\n') + '\n')
log(`vault ${D.vault}, registry ${D.registry}, token ${D.tUSD8} (mock)`)
log(`done. Relayer and app start next.`)
EOF

# Testnet mode: build the app against app/src/deployments.json (mounted from the repo), then serve it.
COPY <<'EOF' /holdfast/docker/testnet-app.sh
#!/bin/sh
set -e
cd /holdfast/app
node -e "const d=require('./src/deployments.json');if(!/^0x[0-9a-fA-F]{40}$/.test(d.vault||'')){console.error('app/src/deployments.json has no vault: run node scripts/deploy-aevum.mjs first');process.exit(1)}"
node node_modules/vite/bin/vite.js build --outDir /tmp/dist --emptyOutDir --logLevel warn
exec node node_modules/vite/bin/vite.js preview --outDir /tmp/dist --host 0.0.0.0 --port 8080 --strictPort
EOF
RUN chmod +x /holdfast/docker/testnet-app.sh

EXPOSE 8545 8787 8080
CMD ["node", "/holdfast/docker/local-deploy.mjs"]
