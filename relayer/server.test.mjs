// Relayer against a real local chain: own anvil (:8551) + Deploy/Seed with throwaway keys + relayers on :8797-8799.
// Run: npm test   (needs Foundry in ~/.foundry/bin or on PATH)
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { keccak256, encodeAbiParameters, encodeFunctionData } from 'viem'
import { generatePrivateKey, privateKeyToAccount, privateKeyToAddress } from 'viem/accounts'

const here = fileURLToPath(new URL('.', import.meta.url)), contracts = join(here, '../contracts')
const exe = n => { const p = join(homedir(), '.foundry', 'bin', n + (process.platform === 'win32' ? '.exe' : '')); try { readFileSync(p); return p } catch { return n } }
const RPC = 'http://127.0.0.1:8551', DEAD_RPC = 'http://127.0.0.1:8552'
const MAIN = 'http://127.0.0.1:8797', LIMITED = 'http://127.0.0.1:8798', DEAD = 'http://127.0.0.1:8799'
const K = Object.fromEntries(['DEPLOYER_PK', 'RELAYER_PK', 'OWNER_PK', 'PHARMACY_PK', 'HAULAGE_PK', 'NORTHGATE_PK', 'GUARDIAN_SEED', 'OWNER_RECOVERY_SEED'].map(k => [k, generatePrivateKey()]))
const relayerAddr = privateKeyToAddress(K.RELAYER_PK), owner = privateKeyToAccount(K.OWNER_PK)
const vaultAbi = JSON.parse(readFileSync(join(here, '../app/src/abi/HoldfastVault.json')))
const procs = []
const stop = () => procs.forEach(p => { try { p.kill() } catch {} })
process.on('exit', stop)
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function waitFor(fn, what, ms = 60_000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(200)) { try { if (await fn()) return } catch {} }
  throw new Error(`timed out waiting for ${what}`)
}
const rpc = (method, params = []) => fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).then(r => r.json()).then(j => j.result)
const nonceOf = async () => Number(await rpc('eth_getTransactionCount', [relayerAddr, 'pending']))
const post = async (base, body) => { const r = await fetch(`${base}/execute`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { code: r.status, ...(await r.json()) } }
const get = async (base, path) => { const r = await fetch(base + path); return { code: r.status, ...(await r.json()) } }

let D
// Owner-signed execute(Pay) calldata, built the way app/src/lib.js does.
async function pay({ to = privateKeyToAddress(generatePrivateKey()), amount = 10_000n, nonce = BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000)), deadline, signer = owner } = {}) {
  deadline ??= BigInt(Math.floor(Date.now() / 1000) + 3600)
  const message = { to, amount, nonce, deadline }
  const sig = await signer.signTypedData({ domain: { name: 'Holdfast', version: '1', chainId: 31337, verifyingContract: D.vault }, primaryType: 'Pay', message,
    types: { Pay: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] } })
  return { to: D.vault, data: encodeFunctionData({ abi: vaultAbi, functionName: 'execute', args: [message, sig] }) }
}
function relayer(port, extra) {
  const env = { ...process.env, RELAYER_PK: K.RELAYER_PK, RPC_URL: RPC, CHAIN_ID: '31337', REGISTRY_ADDRESS: D.registry, ALLOWED_VAULTS: '', EXPLORER_URL: 'http://explorer.invalid',
    RATE_PER_MIN: '1000', LOW_BALANCE: '0.05', RECEIPT_WAIT_MS: '20000', PORT: String(port), ...extra }
  const p = spawn(process.execPath, ['server.js'], { cwd: here, env, stdio: ['ignore', 'ignore', 'inherit'] })
  procs.push(p)
  return waitFor(async () => (await fetch(`http://127.0.0.1:${port}/health`)).ok, `relayer :${port}`)
}

before(async () => {
  procs.push(spawn(exe('anvil'), ['--port', '8551', '--hardfork', 'shanghai', '--silent'], { stdio: 'ignore' }))
  await waitFor(() => rpc('eth_chainId'), 'anvil')
  for (const k of ['DEPLOYER_PK', 'RELAYER_PK']) await rpc('anvil_setBalance', [privateKeyToAddress(K[k]), '0x56BC75E2D63100000']) // 100 ETH
  const env = { ...process.env, ...K, TUSD8: '0x0000000000000000000000000000000000000000', DEPLOYMENTS_FILE: './deployments.relayertest.json',
    OWNER_RECOVERY_HASH: keccak256(keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }], [K.OWNER_RECOVERY_SEED, 0n]))) }
  for (const s of ['script/Deploy.s.sol:Deploy', 'script/Seed.s.sol:Seed']) execFileSync(exe('forge'), ['script', s, '--rpc-url', RPC, '--broadcast'], { cwd: contracts, env, stdio: ['ignore', 'ignore', 'inherit'] })
  D = JSON.parse(readFileSync(join(contracts, 'deployments.relayertest.json')))
  await Promise.all([
    relayer(8797),
    relayer(8798, { RATE_PER_MIN: '2', RELAYER_PK: generatePrivateKey() }), // unfunded key: /health must say low
    relayer(8799, { RPC_URL: DEAD_RPC }),
  ])
})
after(stop)

test('health reports rpc, chain, balance and low', async () => {
  const h = await get(MAIN, '/health')
  assert.equal(h.code, 200)
  assert.deepEqual([h.rpc, h.chainId, h.balance, h.low, h.relayer], [true, 31337, '100', false, relayerAddr])
  const poor = await get(LIMITED, '/health')
  assert.deepEqual([poor.rpc, poor.balance, poor.low], [true, '0', true])
})

test('bad selector is 403', async () => {
  const r = await post(MAIN, { to: D.vault, data: '0xdeadbeef' })
  assert.deepEqual([r.code, r.error], [403, 'function not allowed'])
})

test('vault not on the allowlist is 403', async () => {
  const before = await nonceOf()
  const r = await post(MAIN, { ...(await pay()), to: privateKeyToAddress(generatePrivateKey()) })
  assert.deepEqual([r.code, r.error], [403, 'not a Holdfast vault'])
  assert.equal(await nonceOf(), before)
})

test('owner-signed payment is confirmed; GET /tx/:hash reports it', async () => {
  const r = await post(MAIN, await pay())
  assert.equal(r.code, 200)
  assert.equal(r.status, 'confirmed')
  assert.match(r.hash, /^0x[0-9a-f]{64}$/)
  const t = await get(MAIN, `/tx/${r.hash}`)
  assert.deepEqual([t.code, t.hash, t.status, typeof t.blockNumber], [200, r.hash, 'confirmed', 'number'])
})

test('GET /tx validates the hash and 404s an unknown one', async () => {
  assert.equal((await get(MAIN, '/tx/0x1234')).code, 400)
  assert.equal((await get(MAIN, `/tx/0x${'ab'.repeat(32)}`)).code, 404)
})

test('duplicate request returns the same hash and sends once (also when simultaneous)', async () => {
  const body = await pay(), n0 = await nonceOf()
  const [a, b] = await Promise.all([post(MAIN, body), post(MAIN, body)])
  const c = await post(MAIN, { ...body, to: body.to.toLowerCase() })
  assert.deepEqual([a.code, b.code, c.code], [200, 200, 200])
  assert.equal(a.hash, b.hash)
  assert.equal(a.hash, c.hash)
  assert.equal(c.status, 'confirmed')
  assert.equal(await nonceOf(), n0 + 1)
})

test('a call that would revert is refused before sending: 422 with the error name', async () => {
  const n0 = await nonceOf()
  const forged = await pay({ signer: privateKeyToAccount(generatePrivateKey()) })
  for (let i = 0; i < 2; i++) { // a failure before broadcast is not cached: the repeat is evaluated (and refused) again
    const bad = await post(MAIN, forged)
    assert.deepEqual([bad.code, bad.error, bad.hash], [422, 'BadSignature', undefined])
  }
  const nonce = 777n, ok = await post(MAIN, await pay({ nonce }))
  assert.equal(ok.status, 'confirmed')
  const again = await post(MAIN, await pay({ nonce, amount: 20_000n })) // same signed nonce, different payment
  assert.deepEqual([again.code, again.error], [422, 'NonceUsed'])
  assert.equal(await nonceOf(), n0 + 1)
})

test('not mined within the wait: pending, then reverted on chain with the decoded error via /tx', async () => {
  const quick = 'http://127.0.0.1:8796'
  await relayer(8796, { RECEIPT_WAIT_MS: '1500' })
  await rpc('evm_setAutomine', [false])
  try {
    const ts = Number((await rpc('eth_getBlockByNumber', ['latest', false])).timestamp)
    const r = await post(quick, await pay({ deadline: BigInt(ts + 30) }))
    assert.deepEqual([r.code, r.status, r.blockNumber], [200, 'pending', undefined])
    assert.equal((await get(quick, `/tx/${r.hash}`)).status, 'pending')
    await rpc('evm_setNextBlockTimestamp', [ts + 120]) // past the signed deadline: the vault reverts Expired
    await rpc('evm_mine')
    const t = await get(MAIN, `/tx/${r.hash}`)
    assert.deepEqual([t.code, t.status, t.error, typeof t.blockNumber], [200, 'reverted', 'Expired', 'number'])
  } finally { await rpc('evm_setAutomine', [true]) }
})

test('rate limit is 429', async () => {
  const body = { ...(await pay()), to: privateKeyToAddress(generatePrivateKey()) } // not a vault: nothing is ever sent
  const codes = []
  for (let i = 0; i < 3; i++) codes.push((await post(LIMITED, body)).code)
  assert.deepEqual(codes, [403, 403, 429])
})

test('RPC down: /execute is 503, /health still answers with rpc false', async () => {
  const r = await post(DEAD, await pay())
  assert.equal(r.code, 503)
  assert.match(r.error, /not reachable/)
  const h = await get(DEAD, '/health')
  assert.deepEqual([h.code, h.rpc, h.balance, h.low, h.chainId], [200, false, null, null, 31337])
  assert.equal((await get(DEAD, `/tx/0x${'ab'.repeat(32)}`)).code, 503)
})
