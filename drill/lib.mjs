// Shared config, clients, ABIs, Lamport keys and the on-disk state for the Q-Day drill.
// All private keys stay in this process (env). Nothing here is ever sent to a browser.
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createPublicClient, createWalletClient, http, defineChain, keccak256, concat, hexToBigInt, encodeAbiParameters,
  toHex, parseUnits, formatUnits, isAddress, getAddress, parseEventLogs,
} from 'viem'
import { privateKeyToAccount, privateKeyToAddress } from 'viem/accounts'

export const DIR = dirname(fileURLToPath(import.meta.url))
try { process.loadEnvFile(resolve(DIR, '.env')) } catch {} // real env vars win
const env = process.env
const path = (v, def) => resolve(DIR, v || def) // relative paths are relative to drill/

const isKey = k => /^0x[0-9a-fA-F]{64}$/.test(k || '')
function need(name) {
  if (!isKey(env[name])) throw new Error(`${name} must be a 0x-prefixed 32-byte hex value (see drill/.env.example)`)
  return env[name]
}

// ---------- deployments + chain ----------
export const DEPLOYMENTS = path(env.DEPLOYMENTS, '../app/src/deployments.json')
export const D = JSON.parse(readFileSync(DEPLOYMENTS, 'utf8'))
for (const k of ['tUSD8', 'registry', 'factory']) if (!isAddress(D[k] || '')) throw new Error(`${DEPLOYMENTS} has no ${k} address`)
export const RPC = env.RPC_URL || D.rpc || 'http://127.0.0.1:8545'
export const CHAIN_ID = Number(env.CHAIN_ID || D.chainId || 31337)
export const EXPLORER = (env.EXPLORER_URL ?? D.explorer ?? (CHAIN_ID === 44005 ? 'https://explorer-test.qday.info' : '')).replace(/\/$/, '')
export const DEC = Number(D.decimals ?? 6)
export const chain = defineChain({
  id: CHAIN_ID, name: CHAIN_ID === 44005 ? 'QDay Aevum Testnet' : `chain ${CHAIN_ID}`,
  nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 }, rpcUrls: { default: { http: [RPC] } },
})
// Aevum's RPC stalls for a minute at times: wait longer and retry reads; sends only wait longer.
export const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 30_000, retryCount: 5 }) })
export const txUrl = h => (EXPLORER && h ? `${EXPLORER}/tx/${h}` : null)
export const addrUrl = a => (EXPLORER && a ? `${EXPLORER}/address/${a}` : null)

// ---------- keys (server side only) ----------
export const owner = privateKeyToAccount(need('DRILL_OWNER_PK')) // the stolen key in the story
export const agent = privateKeyToAccount(need('DRILL_AGENT_PK')) // bill-pay agent session key
// Submits guardian and reset transactions (anyone may). Defaults to the agent key so only three secrets are needed.
export const relayer = privateKeyToAccount(isKey(env.DRILL_RELAYER_PK) ? env.DRILL_RELAYER_PK : env.DRILL_AGENT_PK)
export const GUARDIAN_SEED = need('DRILL_GUARDIAN_SEED')

// ---------- amounts and timing ----------
export const units = v => parseUnits(String(v), DEC)
export const money = v => `$${Number(formatUnits(v, DEC)).toFixed(2)}`
export const CFG = {
  recallWindow: BigInt(env.DRILL_RECALL_WINDOW || 60), // seconds; also how long a re-armed agent session waits
  instantCap: units(env.DRILL_INSTANT_CAP || '0.5'),
  deposit: units(env.DRILL_DEPOSIT || '1.0'),
  thiefAmount: units(env.DRILL_THIEF_AMOUNT || '0.5'),
  agentAmount: units(env.DRILL_AGENT_AMOUNT || '0.3'),
  sessionBudget: units(env.DRILL_SESSION_BUDGET || '1.0'),
  sessionDays: BigInt(env.DRILL_SESSION_DAYS || 30),
}

// Demo stand-ins: the thief's own account (same derivation as the app's Q-Day beat) and the address an injected invoice names.
export const thiefAddr = D.thief || privateKeyToAddress(keccak256(toHex('holdfast-demo-thief')))
export const injectedAddr = privateKeyToAddress(keccak256(toHex('holdfast-drill-injected-invoice')))
export const recoveryAddr = getAddress(env.DRILL_RECOVERY_ADDRESS || privateKeyToAddress(keccak256(concat([GUARDIAN_SEED, toHex('drill-recovery')]))))

// ---------- ABIs (read at runtime so contract changes only need a fresh app/src/abi) ----------
export const ABI_DIR = path(env.ABI_DIR, '../app/src/abi')
export function loadAbi(name) {
  const j = JSON.parse(readFileSync(resolve(ABI_DIR, `${name}.json`), 'utf8'))
  return j.abi ?? j
}
export const vaultAbi = loadAbi('HoldfastVault')
export const factoryAbi = loadAbi('HoldfastFactory')
export const tokenAbi = loadAbi('MockTUSD8') // balanceOf/approve/mint (mint only used with the mock token)

export const fnAbi = (abi, name) => {
  const f = abi.find(x => x.type === 'function' && x.name === name)
  if (!f) throw new Error(`ABI in ${ABI_DIR} has no function ${name}`)
  return f
}
// EIP-712 field list for a struct argument (e.g. executeSession's SessionPay) or for a function's own inputs
// (e.g. grantSession), straight from the ABI so new fields show up without code changes.
export function typedFields(abi, name, { tuple, drop = [] } = {}) {
  const f = fnAbi(abi, name)
  const ins = tuple != null ? f.inputs[tuple].components : f.inputs.filter(i => !drop.includes(i.name))
  return ins.map(i => ({ name: i.name, type: i.type }))
}
// Fills every field of `fields` from `values`; a field the drill doesn't know is a loud error, not a silent zero.
export function fill(fields, values, what) {
  const out = {}
  for (const { name } of fields) {
    if (!(name in values)) throw new Error(`${what}: the ABI has a field "${name}" the drill doesn't fill; update drill/session.mjs`)
    out[name] = values[name]
  }
  return out
}
export const domain = vault => ({ name: 'Holdfast', version: '1', chainId: CHAIN_ID, verifyingContract: vault })
export const freshNonce = () => BigInt(Date.now()) * 1_000_000n + BigInt(Math.floor(Math.random() * 1e6))
export const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 3600)

// ---------- Lamport (matches contracts/src/LamportLib.sol and app/src/lamport.js) ----------
export function genKeypair(seed) {
  const sk = [], pk = []
  for (let i = 0; i < 256; i++) {
    const pair = [0n, 1n].map(b => keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }, { type: 'uint256' }], [seed, BigInt(i), b])))
    sk.push(pair)
    pk.push(pair.map(s => keccak256(s)))
  }
  return { sk, pkHash: keccak256(concat(pk.flat())) }
}
export function lamportSign(sk, m) {
  const x = hexToBigInt(m), sig = [], otherHalves = []
  for (let i = 0; i < 256; i++) {
    const bit = Number((x >> BigInt(255 - i)) & 1n)
    sig.push(sk[i][bit])
    otherHalves.push(keccak256(sk[i][1 - bit]))
  }
  return { sig, otherHalves }
}
// One-time key chain: seed_0 = DRILL_GUARDIAN_SEED, seed_{n+1} = keccak256(seed_n) (same as the app's guardian).
export function guardianSeedAt(i) {
  let s = GUARDIAN_SEED
  for (let n = 0; n < i; n++) s = keccak256(s)
  return s
}

// ---------- state (drill/state.json, gitignored) ----------
export const STATE_FILE = path(env.DRILL_STATE, './state.json')
export function loadState() {
  if (existsSync(STATE_FILE)) return JSON.parse(readFileSync(STATE_FILE, 'utf8'))
  // A host with no disk (Render's free plan) starts from DRILL_VAULT; syncGuardian finds the key from the chain.
  if (env.DRILL_VAULT) return { chainId: CHAIN_ID, vault: env.DRILL_VAULT, owner: owner.address, agent: agent.address, guardianIndex: 0, baseIndex: Number(env.DRILL_GUARDIAN_BASE || 0), runs: 0 }
  return null
}
export function saveState(s) {
  writeFileSync(STATE_FILE + '.tmp', JSON.stringify(s, null, 2) + '\n')
  renameSync(STATE_FILE + '.tmp', STATE_FILE) // atomic: a crash never leaves half a file
}

// Which one-time guardian key the vault trusts now. Starts at the saved index and walks forward, so a crash
// between a guardian tx landing and the state write is repaired on the next start.
export async function syncGuardian(state) {
  const onChain = await pub.readContract({ address: state.vault, abi: vaultAbi, functionName: 'guardianPkHash' })
  // Each guardian action uses one key, so a vault made with key #base now trusts key #base + guardianNonce.
  const guess = (state.baseIndex ?? 0) + Number(await pub.readContract({ address: state.vault, abi: vaultAbi, functionName: 'guardianNonce' }))
  const from = genKeypair(guardianSeedAt(guess)).pkHash === onChain ? guess : state.guardianIndex ?? 0
  for (let i = from, end = i + 16; i < end; i++) {
    if (genKeypair(guardianSeedAt(i)).pkHash === onChain) {
      if (state.guardianIndex !== i) { state.guardianIndex = i; saveState(state) }
      return i
    }
  }
  throw new Error(`the vault's guardian key ${onChain} is not in DRILL_GUARDIAN_SEED's chain (index ${state.guardianIndex}..+16)`)
}

// ---------- tx helpers ----------
export const errName = e => e?.walk?.(x => x?.data?.errorName)?.data?.errorName || e?.cause?.data?.errorName || e?.shortMessage || e?.message || String(e)
const wallets = new Map()
export const walletFor = acct => wallets.get(acct.address) || wallets.set(acct.address, createWalletClient({ account: acct, chain, transport: http(RPC, { timeout: 30_000 }) })).get(acct.address)

/// Sends one contract call and waits for its receipt. `gas` skips estimation so a call that must revert still lands
/// on chain with a hash; its revert reason comes from a simulation run first.
export async function send(acct, address, abi, functionName, args, { gas } = {}) {
  let reason = null
  if (gas) {
    reason = await pub.simulateContract({ account: acct, address, abi, functionName, args }).then(() => null, errName)
  }
  const hash = await walletFor(acct).writeContract({ address, abi, functionName, args, ...(gas && { gas }) })
  const rc = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 })
  const events = rc.status === 'success' ? parseEventLogs({ abi, logs: rc.logs }) : []
  if (!gas && rc.status !== 'success') throw Object.assign(new Error(`${functionName} reverted`), { hash })
  return { hash, status: rc.status, events, reason, block: rc.blockNumber }
}

export const readVault = (vault, functionName, args = []) => pub.readContract({ address: vault, abi: vaultAbi, functionName, args })
export const chainNow = async () => {
  const b = await pub.getBlock()
  return BigInt(Math.max(Math.floor(Date.now() / 1000), Number(b.timestamp)))
}
export const sleep = ms => new Promise(r => setTimeout(r, ms))
export const short = a => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '')
export const clock = sec => new Date(Number(sec) * 1000).toISOString().slice(11, 19) + ' UTC'
