// Watcher against a real local chain: own anvil (:8561), Deploy + Seed with throwaway keys, an RPC proxy that can
// go down (:8562) and a stub Telegram API (:8563). Run: npm test   (needs Foundry in ~/.foundry/bin or on PATH)
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createServer, request } from 'node:http'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { keccak256, encodeAbiParameters, encodeFunctionData } from 'viem'
import { generatePrivateKey, privateKeyToAddress } from 'viem/accounts'

const here = fileURLToPath(new URL('.', import.meta.url)), contracts = join(here, '../contracts')
const exe = n => { const p = join(homedir(), '.foundry', 'bin', n + (process.platform === 'win32' ? '.exe' : '')); try { readFileSync(p); return p } catch { return n } }
const RPC = 'http://127.0.0.1:8561', PROXY = 'http://127.0.0.1:8562', TG = 'http://127.0.0.1:8563'
const TOKEN = '123456:test-token-never-printed'
const K = Object.fromEntries(['DEPLOYER_PK', 'RELAYER_PK', 'OWNER_PK', 'PHARMACY_PK', 'HAULAGE_PK', 'NORTHGATE_PK', 'GUARDIAN_SEED', 'OWNER_RECOVERY_SEED'].map(k => [k, generatePrivateKey()]))
const owner = privateKeyToAddress(K.OWNER_PK)
const vaultAbi = JSON.parse(readFileSync(join(here, '../app/src/abi/HoldfastVault.json')))
const dir = mkdtempSync(join(tmpdir(), 'holdfast-alerts-'))
const procs = []
const stop = () => procs.forEach(p => { try { p.kill() } catch {} })
process.on('exit', stop)
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function waitFor(fn, what, ms = 60_000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(200)) { try { if (await fn()) return } catch {} }
  throw new Error(`timed out waiting for ${what}`)
}
async function rpc(method, params = []) {
  const j = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).then(r => r.json())
  if (j.error) throw new Error(j.error.message)
  return j.result
}

// Stub Telegram: records every sendMessage. RPC proxy: forwards to anvil unless `rpcDown`.
const sent = [], msgs = chat => sent.filter(m => m.chat_id === chat)
const tg = createServer((req, res) => {
  let b = ''
  req.on('data', c => b += c).on('end', () => { sent.push({ path: req.url, ...JSON.parse(b) }); res.setHeader('content-type', 'application/json'); res.end('{"ok":true,"result":{}}') })
})
let rpcDown = false
const proxy = createServer((req, res) => {
  if (rpcDown) return req.socket.destroy()
  req.pipe(request(RPC, { method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res) }))
})

let D, nonce = 0
// The owner sends execute() directly with an empty signature (the vault allows that from the owner).
const pay = (to, amount) => rpc('eth_sendTransaction', [{ from: owner, to: D.vault,
  data: encodeFunctionData({ abi: vaultAbi, functionName: 'execute', args: [{ to, amount, nonce: BigInt(++nonce), deadline: 2n ** 40n }, '0x'] }) }])
function watcher(chat, extra = {}) {
  const p = spawn(process.execPath, ['watcher.mjs'], { cwd: here, env: { ...process.env, TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: chat, TELEGRAM_API: TG,
    RPC_URL: RPC, VAULT: D.vault, EXPLORER_URL: 'http://explorer.test', APP_URL: 'http://app.test/', POLL_MS: '300', STATE_FILE: join(dir, `${chat}.json`), ...extra } })
  p.out = ''
  for (const s of [p.stdout, p.stderr]) s.on('data', d => p.out += d)
  procs.push(p)
  return p
}
const started = p => waitFor(() => p.out.includes('watching'), 'watcher start', 15_000)

before(async () => {
  await Promise.all([new Promise(r => tg.listen(8563, '127.0.0.1', r)), new Promise(r => proxy.listen(8562, '127.0.0.1', r))])
  procs.push(spawn(exe('anvil'), ['--port', '8561', '--hardfork', 'shanghai', '--silent'], { stdio: 'ignore' }))
  await waitFor(() => rpc('eth_chainId'), 'anvil')
  for (const a of [privateKeyToAddress(K.DEPLOYER_PK), owner]) await rpc('anvil_setBalance', [a, '0x56BC75E2D63100000']) // 100 ETH
  await rpc('anvil_impersonateAccount', [owner])
  const env = { ...process.env, ...K, TUSD8: '0x0000000000000000000000000000000000000000', DEPLOYMENTS_FILE: './deployments.alertstest.json',
    OWNER_RECOVERY_HASH: keccak256(keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }], [K.OWNER_RECOVERY_SEED, 0n]))) }
  for (const s of ['script/Deploy.s.sol:Deploy', 'script/Seed.s.sol:Seed']) execFileSync(exe('forge'), ['script', s, '--rpc-url', RPC, '--broadcast'], { cwd: contracts, env, stdio: ['ignore', 'ignore', 'inherit'] })
  D = JSON.parse(readFileSync(join(contracts, 'deployments.alertstest.json')))
})
after(() => {
  stop()
  tg.close(); proxy.close(); proxy.closeAllConnections(); tg.closeAllConnections()
  rmSync(dir, { recursive: true, force: true })
})

let first
test('held payment: one Telegram message with amount, payee, release time, explorer and guardian links', async t => {
  first = watcher('held')
  await started(first)
  const to = privateKeyToAddress(generatePrivateKey()), hash = await pay(to, 1_250_000n)
  await waitFor(() => msgs('held').length, 'the alert', 15_000)
  await sleep(1500) // nothing else may follow
  const m = msgs('held')
  assert.equal(m.length, 1)
  assert.equal(m[0].path, `/bot${TOKEN}/sendMessage`)
  for (const s of ['Holdfast: 1.25 tUSD8 to unverified', to, 'NOT on the trusted payee list', '(5 minutes left)', `http://explorer.test/tx/${hash}`, 'Guardian screen: http://app.test/#guardian'])
    assert.ok(m[0].text.includes(s), `message lacks "${s}":\n${m[0].text}`)
  t.diagnostic(m[0].text)
})

test('restart with the same STATE_FILE: no repeat, and a payment made while it was stopped is sent once', async () => {
  first.kill()
  await new Promise(r => first.exitCode !== null ? r() : first.once('exit', r))
  const hash = await pay(D.pharmacy, 1_100_000n) // above the 1.00 instant cap: held even for a registered payee
  const again = watcher('held')
  await started(again)
  await waitFor(() => msgs('held').length >= 2, 'the alert', 15_000)
  await sleep(1500)
  const m = msgs('held')
  assert.equal(m.length, 2)
  assert.ok(m[1].text.includes(`Kestrel Pharmacy (${D.pharmacy})`) && m[1].text.includes(hash), m[1].text)
  again.kill()
})

test('RPC down: keeps running and logging, alerts once when the RPC is back', async () => {
  const w = watcher('down', { RPC_URL: PROXY })
  await started(w)
  await sleep(600) // first state saved
  rpcDown = true
  const hash = await pay(privateKeyToAddress(generatePrivateKey()), 20_000n)
  await waitFor(() => w.out.includes('retrying'), 'an RPC error line', 15_000)
  await sleep(1000)
  assert.equal(w.exitCode, null)
  assert.equal(msgs('down').length, 0)
  rpcDown = false
  await waitFor(() => msgs('down').length, 'the alert after recovery', 15_000)
  await sleep(1500)
  assert.equal(msgs('down').length, 1)
  assert.ok(msgs('down')[0].text.includes(hash))
  assert.ok(!w.out.includes(TOKEN), 'token printed')
  w.kill()
})

test('20 payments held in one block: one message with count, total and first release', async () => {
  const w = watcher('batch')
  await started(w)
  await sleep(600)
  const to = privateKeyToAddress(generatePrivateKey())
  await rpc('evm_setAutomine', [false])
  for (let i = 0; i < 20; i++) await pay(to, 5_000n) // the seeded vault has about 0.13 tUSD8 left unreserved here
  await rpc('evm_mine')
  await rpc('evm_setAutomine', [true])
  await waitFor(() => msgs('batch').length, 'the batch alert', 15_000)
  await sleep(1500)
  const m = msgs('batch')
  assert.equal(m.length, 1)
  assert.match(m[0].text, /^Holdfast: 20 payments to unverified 0x\w{4}…\w{4} waiting, 0.1 tUSD8 total, first leaves at \d\d:\d\d UTC on \d+ \w+ \(5 minutes left\)\n/)
  w.kill()
})

test('no token: prints one line, exits 0, sends nothing', async () => {
  const n = sent.length, w = watcher('off', { TELEGRAM_BOT_TOKEN: '' })
  const code = await new Promise(r => w.on('exit', r))
  assert.equal(code, 0)
  assert.match(w.out, /^alerts off/)
  assert.equal(sent.length, n)
})
