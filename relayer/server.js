import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { createWalletClient, createPublicClient, http, defineChain, isAddress, isHex, toFunctionSelector, getAddress, keccak256, decodeErrorResult, formatEther, parseEther } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

// relayer/.env first, then the root .env (same names: RELAYER_PK, RPC_URL, CHAIN_ID); real env vars win over both
for (const f of ['.env', '../.env']) try { process.loadEnvFile(new URL(f, import.meta.url)) } catch {}
const env = process.env
const RPC = env.RPC_URL || 'https://rpc-test.qday.info'
const EXPLORER = env.EXPLORER_URL || 'https://explorer-test.qday.info'
const WAIT = Number(env.RECEIPT_WAIT_MS || 20_000), LOW = parseEther(env.LOW_BALANCE || '0.05')
const chain = defineChain({ id: Number(env.CHAIN_ID || 44005), name: 'QDay Aevum Testnet', nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } })
const account = privateKeyToAccount(env.RELAYER_PK)
const transport = http(RPC, { retryCount: 0, timeout: 10_000 }) // retries are ours (rpc() and send() below), so a send is never repeated blindly
const wallet = createWalletClient({ account, chain, transport })
const pub = createPublicClient({ chain, transport, pollingInterval: 1_000 })

const abiDir = new URL('../app/src/abi/', import.meta.url)
const loadAbi = name => { try { const j = JSON.parse(readFileSync(new URL(`${name}.json`, abiDir))); return j.abi ?? j } catch { console.warn(`no ABI ${name}.json in app/src/abi`); return [] } }
const NAMES = ['execute', 'recall', 'guardianCancelAll', 'unfreeze', 'release', 'rescue', 'executeSession', 'grantSession', 'revokeSession', 'approve', 'recoverOwner', 'executeRecovery'] // rescue only ever pays recoveryAddress
// "settings" covers whatever the settings setter is called (e.g. setSettings / updateSettings); views excluded.
const vaultAbi = loadAbi('HoldfastVault')
const selectors = new Set(vaultAbi
  .filter(f => f.type === 'function' && !['view', 'pure'].includes(f.stateMutability) && (NAMES.includes(f.name) || /settings/i.test(f.name)))
  .map(f => toFunctionSelector(f)))
const regAbi = loadAbi('PayeeBondRegistry')
const errAbi = [...vaultAbi, ...regAbi, ...loadAbi('HoldfastFactory')].filter(f => f.type === 'error')
const allow = new Set((env.ALLOWED_VAULTS || '').split(',').filter(isAddress).map(a => getAddress(a)))
let REGISTRY = env.REGISTRY_ADDRESS
try { REGISTRY ||= JSON.parse(readFileSync(new URL('../app/src/deployments.json', import.meta.url))).registry } catch {}

// Revert data from a viem error, decoded to the custom error name ("TooEarly") that the app maps to plain text.
const revertData = e => e?.walk?.(x => typeof x?.data === 'string' && x.data.startsWith('0x'))?.data
const reason = e => { try { return decodeErrorResult({ abi: errAbi, data: revertData(e) }).errorName } catch { return e?.shortMessage || 'the vault refused it' } }
// Network trouble only (fetch failed, reset, timeout, HTTP 5xx/429). A revert or a JSON-RPC error is never transient.
const transient = e => !revertData(e) && (!!e?.walk?.(x => ['TimeoutError', 'SocketClosedError'].includes(x?.name) || (x?.name === 'HttpRequestError' && (!x.status || x.status >= 500 || x.status === 429)))
  || /fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|timed out/i.test(`${e?.details} ${e?.message}`))
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function rpc(fn) { // reads and estimates only; sends go through send()
  for (let i = 1; ; i++) {
    try { return await fn() } catch (e) { if (i >= 3 || !transient(e)) throw e; await sleep(300 * 2 ** i) }
  }
}

// Only vaults the registry owner authorized (registry.vaults) or listed in ALLOWED_VAULTS. factory.isVault is not
// enough: anyone can create a factory vault for their own key and make the relayer pay its gas.
async function isVault(to) {
  if (allow.has(getAddress(to))) return true
  return isAddress(REGISTRY || '') && rpc(() => pub.readContract({ address: REGISTRY, abi: regAbi, functionName: 'vaults', args: [to] }))
}

// Fixed one-minute windows per vault and per IP. shortcut: in-memory, resets on restart; use a shared store if scaled out.
const LIMIT = Number(env.RATE_PER_MIN || 30), hits = new Map()
function limited(key) {
  const now = Date.now(), h = hits.get(key)
  if (!h || now - h.t > 60_000) { hits.set(key, { t: now, n: 1 }); return false }
  return ++h.n > LIMIT
}

// One tx in flight, through to its receipt (or the bounded wait): parallel calls are estimated after the previous one
// lands, so they fail estimation (free) instead of reverting on chain at the relayer's cost.
let queue = Promise.resolve()
const serial = fn => (queue = queue.then(fn, fn))

// Signed locally so the hash is known before broadcast: a retry first asks the node for that hash, so it never sends twice.
async function send(to, data) {
  const nonce = await rpc(() => pub.getTransactionCount({ address: account.address, blockTag: 'pending' }))
  let req
  try { req = await rpc(() => wallet.prepareTransactionRequest({ to, data, nonce })) } // estimateGas: a revert is refused here and costs nothing
  catch (e) { throw !transient(e) && (revertData(e) || /revert/i.test(e?.message)) ? [422, reason(e)] : e }
  const raw = await wallet.signTransaction(req), hash = keccak256(raw)
  for (let i = 1; ; i++) {
    try { await pub.sendRawTransaction({ serializedTransaction: raw }); break } catch (e) {
      if (await pub.getTransaction({ hash }).then(() => true, () => false)) break // it reached the node after all
      if (i >= 3 || !transient(e)) throw e
      await sleep(300 * 2 ** i)
    }
  }
  return { hash, rc: await pub.waitForTransactionReceipt({ hash, timeout: WAIT }).catch(() => null) }
}

// { hash, status: confirmed | reverted | pending, blockNumber?, error?, explorerUrl }; error = the revert's custom error name.
async function result(hash, rc) {
  const out = { hash, status: !rc ? 'pending' : rc.status === 'success' ? 'confirmed' : 'reverted', explorerUrl: `${EXPLORER}/tx/${hash}` }
  if (rc) out.blockNumber = Number(rc.blockNumber)
  if (out.status === 'reverted') { // replay it on the state of the block it reverted in to read the reason
    const tx = await pub.getTransaction({ hash }).catch(() => null)
    out.error = tx ? await pub.call({ account: tx.from, to: tx.to, data: tx.input, blockNumber: rc.blockNumber }).then(() => 'reverted', reason) : 'reverted'
  }
  return out
}
const unless = name => e => { if (e?.name === name) return null; throw e }
async function lookup(hash) {
  const rc = await rpc(() => pub.getTransactionReceipt({ hash })).catch(unless('TransactionReceiptNotFoundError'))
  if (!rc && !(await rpc(() => pub.getTransaction({ hash })).catch(unless('TransactionNotFoundError')))) throw [404, 'unknown transaction']
  return result(hash, rc)
}

// Idempotency: the same {to,data} within 10 minutes gets the first tx back (current status) instead of a second send.
// The entry holds the in-flight promise, so simultaneous duplicates share one send; a failure before broadcast is dropped.
// shortcut: in-memory, lost on restart (the vault's signed nonces still stop a replay from paying twice).
const TTL = 10 * 60_000, seen = new Map()

async function handle({ to, data }, ip) {
  if (!isAddress(to) || !isHex(data) || data.length < 10) throw [400, 'bad to/data']
  if (!selectors.has(data.slice(0, 10).toLowerCase())) throw [403, 'function not allowed']
  if (limited(`ip:${ip}`) || limited(`vault:${getAddress(to)}`)) throw [429, 'too many requests, try again in a minute']
  const now = Date.now(), key = keccak256((to + data.slice(2)).toLowerCase())
  for (const [k, v] of seen) if (now - v.t > TTL) seen.delete(k)
  const first = seen.get(key)?.p
  if (first) return lookup((await first).hash)
  const p = (async () => {
    if (!(await isVault(to))) throw [403, 'not a Holdfast vault']
    return serial(() => send(to, data))
  })()
  seen.set(key, { t: now, p })
  p.catch(() => { if (seen.get(key)?.p === p) seen.delete(key) })
  const { hash, rc } = await p
  return result(hash, rc)
}

async function health() {
  const [id, bal] = await Promise.all([pub.getChainId(), pub.getBalance({ address: account.address })]).catch(() => [])
  const up = bal !== undefined
  return { relayer: account.address, rpc: up, chainId: up ? id : chain.id, balance: up ? formatEther(bal) : null, low: up ? bal < LOW : null, registry: REGISTRY, selectors: [...selectors] }
}

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, GET, OPTIONS', 'content-type': 'application/json' }
createServer(async (req, res) => {
  const reply = (code, body) => { res.writeHead(code, cors); res.end(JSON.stringify(body)) }
  const fail = e => Array.isArray(e) ? reply(e[0], { error: e[1] })
    : transient(e) ? reply(503, { error: 'the network is not reachable right now, try again shortly' }) : reply(500, { error: e?.shortMessage || e?.message })
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end()
  // always 200, with rpc: false when the RPC is down, so the host's health check doesn't restart a healthy relayer
  if (req.method === 'GET' && req.url === '/health') return reply(200, await health())
  if (req.method === 'GET' && req.url.startsWith('/tx/')) {
    const hash = req.url.slice(4)
    if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) return reply(400, { error: 'bad hash' })
    return lookup(hash).then(r => reply(200, r), fail)
  }
  if (req.method !== 'POST' || req.url !== '/execute') return reply(404, { error: 'not found' })
  let raw = ''
  for await (const c of req) { raw += c; if (raw.length > 100_000) return reply(413, { error: 'too large' }) }
  let body
  try { body = JSON.parse(raw) || {} } catch { return reply(400, { error: 'bad JSON' }) }
  handle(body, req.socket.remoteAddress).then(r => reply(200, r), fail)
}).listen(env.PORT || 8787, () => console.log(`relayer ${account.address} on :${env.PORT || 8787}, ${selectors.size} selectors`))
