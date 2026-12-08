import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { createWalletClient, createPublicClient, http, defineChain, isAddress, isHex, toFunctionSelector, getAddress } from 'viem'
import { privateKeyToAccount, nonceManager } from 'viem/accounts'

// relayer/.env first, then the root .env (same names: RELAYER_PK, RPC_URL, CHAIN_ID); real env vars win over both
for (const f of ['.env', '../.env']) try { process.loadEnvFile(new URL(f, import.meta.url)) } catch {}
const env = process.env
const RPC = env.RPC_URL || 'https://rpc-test.qday.info'
const EXPLORER = env.EXPLORER_URL || 'https://explorer-test.qday.info'
const chain = defineChain({ id: Number(env.CHAIN_ID || 44005), name: 'QDay Aevum Testnet', nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } })
const account = privateKeyToAccount(env.RELAYER_PK, { nonceManager })
const wallet = createWalletClient({ account, chain, transport: http(RPC) })
const pub = createPublicClient({ chain, transport: http(RPC) })

const abiDir = new URL('../app/src/abi/', import.meta.url)
const loadAbi = name => { try { const j = JSON.parse(readFileSync(new URL(`${name}.json`, abiDir))); return j.abi ?? j } catch { console.warn(`no ABI ${name}.json in app/src/abi`); return [] } }
const NAMES = ['execute', 'recall', 'guardianCancelAll', 'unfreeze', 'release', 'rescue', 'executeSession', 'grantSession', 'revokeSession', 'approve', 'recoverOwner', 'executeRecovery'] // rescue only ever pays recoveryAddress
// "settings" covers whatever the settings setter is called (e.g. setSettings / updateSettings); views excluded.
const selectors = new Set(loadAbi('HoldfastVault')
  .filter(f => f.type === 'function' && !['view', 'pure'].includes(f.stateMutability) && (NAMES.includes(f.name) || /settings/i.test(f.name)))
  .map(f => toFunctionSelector(f)))
const regAbi = loadAbi('PayeeBondRegistry')
const allow = new Set((env.ALLOWED_VAULTS || '').split(',').filter(isAddress).map(a => getAddress(a)))
let REGISTRY = env.REGISTRY_ADDRESS
try { REGISTRY ||= JSON.parse(readFileSync(new URL('../app/src/deployments.json', import.meta.url))).registry } catch {}

// Only vaults the registry owner authorized (registry.vaults) or listed in ALLOWED_VAULTS. factory.isVault is not
// enough: anyone can create a factory vault for their own key and make the relayer pay its gas.
async function isVault(to) {
  if (allow.has(getAddress(to))) return true
  return isAddress(REGISTRY || '') && pub.readContract({ address: REGISTRY, abi: regAbi, functionName: 'vaults', args: [to] })
}

// Fixed one-minute windows per vault and per IP. shortcut: in-memory, resets on restart; use a shared store if scaled out.
const LIMIT = Number(env.RATE_PER_MIN || 30), hits = new Map()
function limited(key) {
  const now = Date.now(), h = hits.get(key)
  if (!h || now - h.t > 60_000) { hits.set(key, { t: now, n: 1 }); return false }
  return ++h.n > LIMIT
}

// One tx in flight, through to its receipt: parallel duplicates are estimated after the first lands, so they
// fail estimation (free) instead of reverting on chain at the relayer's cost, and nonces can't collide.
let queue = Promise.resolve()
const serial = fn => (queue = queue.then(fn, fn))

async function handle({ to, data }, ip) {
  if (!isAddress(to) || !isHex(data) || data.length < 10) throw [400, 'bad to/data']
  if (!selectors.has(data.slice(0, 10).toLowerCase())) throw [403, 'function not allowed']
  if (limited(`ip:${ip}`) || limited(`vault:${getAddress(to)}`)) throw [429, 'too many requests, try again in a minute']
  if (!(await isVault(to))) throw [403, 'not a Holdfast vault']
  const hash = await serial(async () => {
    const h = await wallet.sendTransaction({ to, data }) // gas estimation fails on revert, so reverting calls cost nothing
    await pub.waitForTransactionReceipt({ hash: h, timeout: 60_000 }).catch(() => {})
    return h
  })
  return { hash, explorerUrl: `${EXPLORER}/tx/${hash}` }
}

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, GET, OPTIONS', 'content-type': 'application/json' }
createServer(async (req, res) => {
  const reply = (code, body) => { res.writeHead(code, cors); res.end(JSON.stringify(body)) }
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end()
  if (req.method === 'GET' && req.url === '/health') return reply(200, { relayer: account.address, chainId: chain.id, registry: REGISTRY, selectors: [...selectors] })
  if (req.method !== 'POST' || req.url !== '/execute') return reply(404, { error: 'not found' })
  let raw = ''
  for await (const c of req) { raw += c; if (raw.length > 100_000) return reply(413, { error: 'too large' }) }
  try { reply(200, await handle(JSON.parse(raw), req.socket.remoteAddress)) }
  catch (e) { Array.isArray(e) ? reply(e[0], { error: e[1] }) : reply(500, { error: e.shortMessage || e.message }) }
}).listen(env.PORT || 8787, () => console.log(`relayer ${account.address} on :${env.PORT || 8787}, ${selectors.size} selectors`))
