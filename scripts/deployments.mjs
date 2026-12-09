// Turns contracts/deployments.json (written by Deploy + Seed) into the one shape the app reads,
// and copies the contract ABIs the app and relayer use into app/src/abi.
// env AGENT_ADDRESS (optional): the assistant's session-key address, prefilled in the Owner screen.
// Run after `forge script ... Seed`: node scripts/deployments.mjs [in=contracts/deployments.json] [out=app/src/deployments.json]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const c = JSON.parse(readFileSync(new URL(process.argv[2] || 'contracts/deployments.json', root)))
if (!c.vault || /^0x0+$/.test(c.vault)) throw new Error('no vault in the deployments file: run Seed first')
const rpc = process.env.RPC_URL || 'http://127.0.0.1:8545'
const explorer = process.env.EXPLORER_URL ?? (c.chainId === 44005 ? 'https://explorer-test.qday.info' : '')
const dest = new URL(process.argv[3] || 'app/src/deployments.json', root)
let prev = {}
try { prev = JSON.parse(readFileSync(dest)) } catch {}
const out = {
  chainId: c.chainId, rpc, explorer, tUSD8: c.tUSD8, mockToken: c.mockToken, registry: c.registry, identity: c.identity, factory: c.factory,
  vault: c.vault, owner: c.owner, recoveryAddress: c.recoveryAddress, decimals: 6, startBlock: c.startBlock,
  agent: process.env.AGENT_ADDRESS || (prev.vault === c.vault ? prev.agent : undefined), // the bill-pay agent's session key (public address only)
  demo: process.env.DEMO_AMOUNTS ? JSON.parse(process.env.DEMO_AMOUNTS) : prev.vault === c.vault ? prev.demo : undefined, // Try-it amounts on a small-budget deploy
  payees: [
    { name: 'Kestrel Pharmacy', address: c.pharmacy },
    { name: 'Kestrel Haulage', address: c.haulage },
    { name: 'Northgate Supply Co', address: c.northgate },
  ],
}
writeFileSync(dest, JSON.stringify(out, null, 2) + '\n')

mkdirSync(new URL('app/src/abi/', root), { recursive: true })
for (const n of ['HoldfastVault', 'PayeeBondRegistry', 'MockTUSD8', 'HoldfastFactory']) {
  const { abi } = JSON.parse(readFileSync(new URL(`contracts/out/${n}.sol/${n}.json`, root)))
  writeFileSync(new URL(`app/src/abi/${n}.json`, root), JSON.stringify(abi, null, 1) + '\n')
}
console.log(`wrote ${dest.pathname} (chain ${c.chainId}, vault ${c.vault}) and app/src/abi/*.json`)
