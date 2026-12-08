import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { createWalletClient, createPublicClient, http, defineChain, isAddress, isHex, toFunctionSelector, getAddress } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

try { process.loadEnvFile(new URL('.env', import.meta.url)) } catch {}
const env = process.env
const RPC = env.RPC_URL || 'https://rpc-test.qday.info'
const EXPLORER = env.EXPLORER_URL || 'https://explorer-test.qday.info'
const chain = defineChain({ id: Number(env.CHAIN_ID || 44005), name: 'QDay Aevum Testnet', nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } })
const account = privateKeyToAccount(env.RELAYER_PK)
const wallet = createWalletClient({ account, chain, transport: http(RPC) })
const pub = createPublicClient({ chain, transport: http(RPC) })

const abiDir = new URL('../app/src/abi/', import.meta.url)
const loadAbi = name => { try { const j = JSON.parse(readFileSync(new URL(`${name}.json`, abiDir))); return j.abi ?? j } catch { console.warn(`no ABI ${name}.json in app/src/abi`); return [] } }
const NAMES = ['execute', 'recall', 'guardianCancelAll', 'unfreeze', 'release']
// "settings" covers whatever the settings setter is called (e.g. setSettings / updateSettings); views excluded.
const selectors = new Set(loadAbi('HoldfastVault')
  .filter(f => f.type === 'function' && !['view', 'pure'].includes(f.stateMutability) && (NAMES.includes(f.name) || /settings/i.test(f.name)))
  .map(f => toFunctionSelector(f)))
const factoryAbi = loadAbi('HoldfastFactory')
const hasIsVault = factoryAbi.some(f => f.name === 'isVault')
const allow = new Set((env.ALLOWED_VAULTS || '').split(',').filter(isAddress).map(a => getAddress(a)))

async function isVault(to) {
  if (hasIsVault && env.FACTORY_ADDRESS) return pub.readContract({ address: env.FACTORY_ADDRESS, abi: factoryAbi, functionName: 'isVault', args: [to] })
  return allow.has(getAddress(to))
}

async function handle({ to, data }) {
  if (!isAddress(to) || !isHex(data) || data.length < 10) throw [400, 'bad to/data']
  if (!selectors.has(data.slice(0, 10).toLowerCase())) throw [403, 'function not allowed']
  if (!(await isVault(to))) throw [403, 'not a Holdfast vault']
  const hash = await wallet.sendTransaction({ to, data }) // gas estimation fails on revert, so reverting calls cost nothing
  return { hash, explorerUrl: `${EXPLORER}/tx/${hash}` }
}

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, GET, OPTIONS', 'content-type': 'application/json' }
createServer(async (req, res) => {
  const reply = (code, body) => { res.writeHead(code, cors); res.end(JSON.stringify(body)) }
  if (req.method === 'OPTIONS') return res.writeHead(204, cors).end()
  if (req.method === 'GET' && req.url === '/health') return reply(200, { relayer: account.address, chainId: chain.id, selectors: [...selectors] })
  if (req.method !== 'POST' || req.url !== '/execute') return reply(404, { error: 'not found' })
  let raw = ''
  for await (const c of req) { raw += c; if (raw.length > 100_000) return reply(413, { error: 'too large' }) }
  try { reply(200, await handle(JSON.parse(raw))) }
  catch (e) { Array.isArray(e) ? reply(e[0], { error: e[1] }) : reply(500, { error: e.shortMessage || e.message }) }
}).listen(env.PORT || 8787, () => console.log(`relayer ${account.address} on :${env.PORT || 8787}, ${selectors.size} selectors`))
