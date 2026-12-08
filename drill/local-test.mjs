// End-to-end check on a throwaway local chain, touching nothing outside drill/ and the OS temp dir:
// anvil (shanghai) -> Deploy + Seed from a temp copy of contracts/ -> drill setup -> server -> POST /drill/run twice
// (first streamed, second plain JSON) + a concurrent run refused with 409 + /drill/status.
// Run from drill/: node local-test.mjs      (needs Foundry in ~/.foundry/bin and contracts/lib installed)
import { spawn, execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generatePrivateKey, privateKeyToAddress } from 'viem/accounts'
import { keccak256, encodeAbiParameters } from 'viem'

const DRILL = fileURLToPath(new URL('.', import.meta.url))
const ROOT = resolve(DRILL, '..')
const exe = n => { const p = join(homedir(), '.foundry', 'bin', n + (process.platform === 'win32' ? '.exe' : '')); return existsSync(p) ? p : n }
const PORT_RPC = 8546, PORT = 8791, RPC = `http://127.0.0.1:${PORT_RPC}`, API = `http://127.0.0.1:${PORT}`
const tmp = join(tmpdir(), `holdfast-drill-${Date.now()}`)
const procs = []
const start = (cmd, args, opts) => { const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts }); procs.push(p); return p }
process.on('exit', () => procs.forEach(p => { try { p.kill() } catch {} }))
const sleep = ms => new Promise(r => setTimeout(r, ms))
const waitFor = async (fn, what, ms = 60_000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(300)) { try { if (await fn()) return } catch {} } throw new Error(`timed out: ${what}`) }
const rpc = (method, params = []) => fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).then(r => r.json())

const K = Object.fromEntries(['DEPLOYER_PK', 'OWNER_PK', 'PHARMACY_PK', 'HAULAGE_PK', 'NORTHGATE_PK', 'DRILL_OWNER_PK', 'DRILL_AGENT_PK', 'DRILL_RELAYER_PK', 'DRILL_GUARDIAN_SEED'].map(k => [k, generatePrivateKey()]))

try {
  // 1. temp copy of contracts (src + script), libs read in place
  const c = join(tmp, 'contracts'), lib = join(ROOT, 'contracts', 'lib').replaceAll('\\', '/')
  mkdirSync(c, { recursive: true })
  for (const d of ['src', 'script']) cpSync(join(ROOT, 'contracts', d), join(c, d), { recursive: true })
  writeFileSync(join(c, 'foundry.toml'), `[profile.default]
src = "src"
out = "out"
libs = ["${lib}"]
optimizer = true
optimizer_runs = 200
evm_version = "shanghai"
remappings = ["@openzeppelin/contracts/=${lib}/openzeppelin-contracts/contracts/", "forge-std/=${lib}/forge-std/src/"]
fs_permissions = [{ access = "read-write", path = "./deployments.anvil.json" }]
`)
  console.log(`temp copy: ${tmp}`)

  // 2. chain + deploy + seed
  start(exe('anvil'), ['--port', String(PORT_RPC), '--hardfork', 'shanghai', '--silent'])
  await waitFor(async () => (await rpc('eth_chainId')).result, 'anvil')
  for (const k of ['DEPLOYER_PK', 'OWNER_PK', 'DRILL_OWNER_PK', 'DRILL_AGENT_PK', 'DRILL_RELAYER_PK']) await rpc('anvil_setBalance', [privateKeyToAddress(K[k]), '0x56BC75E2D63100000'])
  const fenv = { ...process.env, ...K, TUSD8: '0x0000000000000000000000000000000000000000', DEPLOYMENTS_FILE: './deployments.anvil.json',
    OWNER_RECOVERY_HASH: keccak256(keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }], [generatePrivateKey(), 0n]))) }
  for (const s of ['script/Deploy.s.sol:Deploy', 'script/Seed.s.sol:Seed']) {
    execFileSync(exe('forge'), ['script', s, '--rpc-url', RPC, '--broadcast'], { cwd: c, env: fenv, stdio: ['ignore', 'ignore', 'inherit'] })
  }
  const dep = JSON.parse(readFileSync(join(c, 'deployments.anvil.json')))
  const abiDir = join(tmp, 'abi')
  mkdirSync(abiDir)
  for (const n of ['HoldfastVault', 'HoldfastFactory', 'MockTUSD8', 'PayeeBondRegistry']) {
    writeFileSync(join(abiDir, `${n}.json`), JSON.stringify(JSON.parse(readFileSync(join(c, 'out', `${n}.sol`, `${n}.json`))).abi))
  }
  const deployments = join(tmp, 'deployments.json')
  writeFileSync(deployments, JSON.stringify({ chainId: 31337, rpc: RPC, explorer: '', tUSD8: dep.tUSD8, mockToken: dep.mockToken, registry: dep.registry, factory: dep.factory, decimals: 6,
    payees: [{ name: 'Kestrel Pharmacy', address: dep.pharmacy }, { name: 'Kestrel Haulage', address: dep.haulage }, { name: 'Northgate Supply Co', address: dep.northgate }] }, null, 2))

  // 3. drill setup + server (all config via env, so drill/.env is not read for anything that matters)
  const denv = { ...process.env, DRILL_OWNER_PK: K.DRILL_OWNER_PK, DRILL_AGENT_PK: K.DRILL_AGENT_PK, DRILL_RELAYER_PK: K.DRILL_RELAYER_PK, DRILL_GUARDIAN_SEED: K.DRILL_GUARDIAN_SEED,
    RPC_URL: RPC, CHAIN_ID: '31337', EXPLORER_URL: '', DEPLOYMENTS: deployments, ABI_DIR: abiDir, DRILL_STATE: join(tmp, 'state.json'), DRILL_RECALL_WINDOW: '10', PORT: String(PORT) }
  console.log('\n$ node setup.mjs')
  execFileSync(process.execPath, ['setup.mjs'], { cwd: DRILL, env: denv, stdio: 'inherit' })
  const srv = start(process.execPath, ['server.mjs'], { cwd: DRILL, env: denv })
  srv.stdout.on('data', d => process.stdout.write(`[server] ${d}`)); srv.stderr.on('data', d => process.stderr.write(`[server] ${d}`))
  await waitFor(async () => (await fetch(`${API}/health`)).ok, 'server')

  const check = (run, label) => {
    const steps = run.steps.filter(s => s.n > 0)
    const want = [1, 2, 3, 4, 5, 6, 6]
    const ok = run.ok && steps.length === 7 && steps.every((s, i) => s.n === want[i] && s.txHash && s.ok)
      && steps[4].status === 'reverted' && steps.filter(s => s.n !== 5).every(s => s.status === 'success')
    console.log(`\n${ok ? 'ok  ' : 'FAIL'} ${label}: run ${run.runId}`)
    for (const s of run.steps) console.log(`  ${s.n} ${s.ok ? 'ok ' : 'BAD'} ${String(s.status).padEnd(8)} ${s.txHash}  ${s.name}\n                 ${s.outcome}`)
    if (!ok) throw new Error(`${label} failed`)
  }

  // 4. run 1, streamed; a second request while it runs must get 409
  const t1 = Date.now()
  const r1 = fetch(`${API}/drill/run?stream=1`, { method: 'POST' })
  await sleep(300)
  const busy = await fetch(`${API}/drill/run`, { method: 'POST' })
  console.log(`${busy.status === 409 ? 'ok  ' : 'FAIL'} concurrent run refused: ${busy.status} ${(await busy.json()).error}`)
  if (busy.status !== 409) throw new Error('no global lock')
  const lines = (await (await r1).text()).trim().split('\n').map(l => JSON.parse(l))
  console.log(`stream events: ${lines.map(l => l.type).join(', ')}`)
  const done = lines.find(l => l.type === 'done')
  if (!done) throw new Error(`run 1: ${JSON.stringify(lines.at(-1))}`)
  check(done.run, `run 1 (streamed, ${Math.round((Date.now() - t1) / 1000)}s)`)

  // 5. run 2 right after, plain JSON (waits out the re-armed session's safety window first)
  const t2 = Date.now()
  const r2 = await fetch(`${API}/drill/run`, { method: 'POST' })
  const run2 = await r2.json()
  if (r2.status !== 200) throw new Error(`run 2: HTTP ${r2.status} ${JSON.stringify(run2)}`)
  check(run2, `run 2 (JSON, ${Math.round((Date.now() - t2) / 1000)}s)`)

  const st = await (await fetch(`${API}/drill/status`)).json()
  console.log('\nGET /drill/status ->', JSON.stringify({ ...st, lastRun: st.lastRun && { runId: st.lastRun.runId, ok: st.lastRun.ok, steps: st.lastRun.steps?.length } }, null, 1))
  if (st.frozen || st.runs !== 2 || st.guardianKeyIndex !== 4 || st.abiWarning) throw new Error('unexpected status after two runs')
  writeFileSync(join(tmp, 'sample-run.json'), JSON.stringify(run2, null, 2))
  console.log(`\nboth drills passed; sample output in ${join(tmp, 'sample-run.json')}`)
} catch (e) {
  console.error('\nLOCAL TEST FAILED:', e.message)
  process.exitCode = 1
} finally {
  procs.forEach(p => { try { p.kill() } catch {} })
}
