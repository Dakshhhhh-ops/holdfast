import { useEffect, useState } from 'react'
import {
  createPublicClient, createWalletClient, http, defineChain, isAddress, parseEventLogs, nonceManager,
  keccak256, toHex, formatUnits, parseUnits, encodeFunctionData, encodeAbiParameters, toFunctionSelector, recoverTypedDataAddress,
} from 'viem'
import { privateKeyToAccount, generatePrivateKey, privateKeyToAddress } from 'viem/accounts'
import testnet from './deployments.json'
import vaultJson from './abi/HoldfastVault.json'
import regJson from './abi/PayeeBondRegistry.json'
import tokenJson from './abi/MockTUSD8.json'
import { genKeypair, catchUp } from './lamport.js'
import { signOnce } from './guardian-once.js'
import { unfreezeLink } from './unfreeze-link.js'
import { explain, errorName as findError, unsure } from './errors.js'

// `vite --mode anvil` (scripts/local-e2e.mjs) uses the local chain's addresses, never touching the testnet file
const local = import.meta.glob('./deployments.anvil.json', { eager: true, import: 'default' })['./deployments.anvil.json']
const D = import.meta.env.MODE === 'anvil' && local ? local : testnet
export { D }
// accept either a bare ABI array or a forge artifact ({abi: [...]})
export const vaultAbi = vaultJson.abi ?? vaultJson
export const regAbi = regJson.abi ?? regJson
export const tokenAbi = tokenJson.abi ?? tokenJson

export const ready = !!D.rpc && isAddress(D.vault || '')
export const payees = (D.payees || []).filter(p => isAddress(p.address || ''))
export const knownPayees = D.payees || []
const RELAYER = (import.meta.env.VITE_RELAYER_URL || '').replace(/\/$/, '')
export const gasless = !!RELAYER
const DEC = D.decimals ?? 6

export const chain = defineChain({
  id: D.chainId || 1, name: D.chainId === 44005 ? 'Aevum testnet' : 'a local test chain',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [D.rpc || 'http://127.0.0.1:8545'] } },
})
export const pub = createPublicClient({ chain, transport: http() })

// ---------- money & time ----------
export const fmt = v => v == null ? '—' : '$' + Number(formatUnits(v, DEC)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const toUnits = s => parseUnits(String(s || '0'), DEC)
export const clock = sec => new Date(Number(sec) * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
export function left(sec, nowMs) {
  const s = Math.max(0, Math.round(Number(sec) - nowMs / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
export const short = a => a ? `${a.slice(0, 6)}…${a.slice(-4)}` : ''
export const nameOf = a => knownPayees.find(p => p.address && a && p.address.toLowerCase() === a.toLowerCase())?.name
export const txUrl = h => D.explorer && h ? `${D.explorer.replace(/\/$/, '')}/tx/${h}` : null
export const addrUrl = a => D.explorer && a ? `${D.explorer.replace(/\/$/, '')}/address/${a}` : null
// every custom error in every ABI by selector, so a bare revert selector still gets its plain message
const SELECTORS = Object.fromEntries(Object.values(import.meta.glob('./abi/*.json', { eager: true, import: 'default' }))
  .flatMap(j => (j.abi ?? j).filter(x => x.type === 'error')).map(x => [toFunctionSelector(x), x.name]))
export const why = e => explain(e, SELECTORS) // plain sentence + next step (errors.js)
export const errorName = e => findError(e, SELECTORS) // e.g. 'NameTaken', for the demo's proof text

// demo-only stand-ins for the scam "Bank Security" account and the Q-Day thief
export const bankSecurity = D.bankSecurity || privateKeyToAddress(keccak256(toHex('holdfast-demo-bank-security')))
export const thief = D.thief || privateKeyToAddress(keccak256(toHex('holdfast-demo-thief')))

// ---------- browser storage ----------
// Versioned and scoped to this deployment, so a key or seed saved for an older vault (or an older lamport.js) is never reused.
export const storeKey = k => `hf2:${D.chainId}:${(D.vault || '').toLowerCase()}:${k}`
for (const k of ['hf.ownerKey', 'hf.guardianSeed', 'hf.proof']) localStorage.removeItem(k)
const isKey = k => /^0x[0-9a-fA-F]{64}$/.test(k || '')
// Built with the shared demo owner key and guardian seed: every visitor drives the same vault.
export const sharedDemo = isKey(import.meta.env.VITE_DEMO_OWNER_PK) && isKey(import.meta.env.VITE_DEMO_GUARDIAN_SEED)

// ---------- owner key (demo: kept in this browser) ----------
// Testnet demo only: app/.env (gitignored) may set VITE_DEMO_OWNER_PK to the owner key Seed used, so this browser
// controls the seeded vault. Vite inlines VITE_* into the bundle; acceptable here because beat 4 shows this key on
// screen anyway and the vault holds only faucet tUSD8. Never set it for a real deployment.
export function ownerKey() {
  let k = localStorage.getItem(storeKey('ownerKey'))
  if (!k) localStorage.setItem(storeKey('ownerKey'), (k = isKey(import.meta.env.VITE_DEMO_OWNER_PK) ? import.meta.env.VITE_DEMO_OWNER_PK : generatePrivateKey()))
  return k
}
export const setOwnerKey = k => localStorage.setItem(storeKey('ownerKey'), k)
let acct
const owner = () => (acct?.key === ownerKey() ? acct : (acct = Object.assign(privateKeyToAccount(ownerKey(), { nonceManager }), { key: ownerKey() })))
export const ownerAddress = () => owner().address
const wallet = () => createWalletClient({ account: owner(), chain, transport: http() })

// ---------- proof log (App listens) ----------
export function proof(label, hash, status, note) {
  window.dispatchEvent(new CustomEvent('hf-proof', { detail: { label, hash, status, note, t: Date.now() } }))
}

// ---------- reads ----------
const rd = (address, abi, functionName, args = []) => pub.readContract({ address, abi, functionName, args })
export const readVault = (fn, args) => rd(D.vault, vaultAbi, fn, args)
export const readReg = (fn, args) => rd(D.registry, regAbi, fn, args)
export const vaultBalance = () => rd(D.tUSD8, tokenAbi, 'balanceOf', [D.vault])

export async function heldPayments() {
  const ids = await readVault('pendingIds')
  const rows = await Promise.all(ids.map(async id => {
    const r = await readVault('pending', [id])
    return { id, ...r, releaseAt: Number(r.releaseAt) }
  }))
  return rows.filter(p => p.status === 1) // 1 = Held
}

export async function payeeInfo(address) {
  const [p, capacity] = await Promise.all([readReg('payeeOf', [address]), readReg('instantCapacity', [address])])
  if (!p || p.addr === '0x0000000000000000000000000000000000000000') return { registered: false }
  const agent = await agentOf(address).catch(() => null) // ERC-8004 link, display only
  return { registered: p.addr.toLowerCase() === address.toLowerCase(), name: p.name, bond: p.bond, capacity, custodial: p.custodial, unbonding: Number(p.unbondAt) > 0, agent }
}

export async function checkPayee(to, amount) {
  const [instant, win] = await Promise.all([readReg('isInstantEligible', [to, amount]), readVault('recallWindow')])
  return { instant, window: Number(win) }
}

export async function rotations() {
  const logs = await pub.getContractEvents({ address: D.registry, abi: regAbi, fromBlock: BigInt(D.startBlock || 0) })
  const open = new Map()
  for (const l of logs) {
    const k = l.args.oldAddr?.toLowerCase()
    if (l.eventName === 'RotationRequested') open.set(k, { name: l.args.name, oldAddr: l.args.oldAddr, newAddr: l.args.newAddr, eta: Number(l.args.eta), hash: l.transactionHash })
    if (l.eventName === 'RotationExecuted' || l.eventName === 'RotationFlagged') open.delete(k)
  }
  return [...open.values()]
}

// ---------- writes ----------
// Gasless through the relayer when VITE_RELAYER_URL is set, otherwise the owner key pays gas.
// Returns { hash, status? } (newer relayers say 'confirmed' | 'reverted' | 'pending' and dedupe the same data).
async function submit(functionName, args, sig) {
  if (RELAYER) {
    const data = encodeFunctionData({ abi: vaultAbi, functionName, args: sig ? [...args, sig] : args })
    const r = await fetch(`${RELAYER}/execute`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ to: D.vault, data }), signal: AbortSignal.timeout(WAIT),
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.hash) throw Object.assign(new Error(j.error || `Relayer said ${r.status}`), { status: r.status })
    return j
  }
  return { hash: await wallet().writeContract({ address: D.vault, abi: vaultAbi, functionName, args: sig ? [...args, sig] : args }) }
}

// ---------- send + track: Sending -> Waiting for the network -> Done / Refused / Still waiting ----------
// The screen that started the action listens (parts.jsx useAction). shortcut: one listener at a time, so two actions
// started at the same moment on different cards share it; give each call its own listener if that ever matters.
let listener = null
export function listen(f) { listener = f; return () => { if (listener === f) listener = null } }
const WAIT = 45_000
const nap = ms => new Promise(r => setTimeout(r, ms))
const final = s => s === 'confirmed' || s === 'reverted'

async function txStatus(hash) {
  if (RELAYER) {
    const j = await fetch(`${RELAYER}/tx/${hash}`).then(r => r.ok ? r.json() : null).catch(() => null) // older relayers: 404
    if (j?.status) return j.status
  }
  const rc = await pub.getTransactionReceipt({ hash }).catch(() => null)
  return rc ? (rc.status === 'success' ? 'confirmed' : 'reverted') : 'pending'
}

// Sends once, then follows the hash for up to WAIT. If it can't tell how it ended (connection trouble, relayer busy,
// still pending) it reports 'stuck' and waits for the person's Try again / Check again. A retry repeats the same
// signed message: the relayer dedupes it and the vault's nonce refuses a second payment, so it can't pay twice.
async function track(label, send) {
  const say = listener
  let sent
  for (;;) {
    let problem = null
    try {
      sent ??= await send()
      say?.({ stage: 'waiting' })
      let st = sent.status
      for (const end = Date.now() + WAIT; !final(st) && Date.now() < end;) { st = await txStatus(sent.hash); if (!final(st)) await nap(1500) }
      if (final(st)) {
        const rc = await pub.waitForTransactionReceipt({ hash: sent.hash, timeout: WAIT })
        const ok = rc.status === 'success'
        proof(label, sent.hash, ok ? 'confirmed' : 'reverted', ok ? undefined : sent.error)
        if (!ok) throw Object.assign(new Error(sent.error || 'The network refused it.'), { hash: sent.hash, reverted: true })
        return { hash: sent.hash, events: parseEventLogs({ abi: vaultAbi, logs: rc.logs }) }
      }
    } catch (e) {
      if (e.reverted || !unsure(e, SELECTORS)) { if (!e.reverted) proof(label, sent?.hash ?? null, 'failed', why(e)); throw e }
      problem = e
    }
    // nobody listening (should not happen): look again by itself in 10 s
    await new Promise(again => say ? say({ stage: 'stuck', again, error: problem, hash: sent?.hash }) : setTimeout(again, 10_000))
    say?.({ stage: sent ? 'waiting' : 'sending' })
  }
}

// For the "payments are paused" banner: relayer unreachable, its RPC down, or low on gas money. {} without a relayer.
export async function relayerHealth() {
  if (!RELAYER) return {}
  const j = await fetch(`${RELAYER}/health`, { signal: AbortSignal.timeout(10_000) }).then(r => r.ok ? r.json() : null).catch(() => null)
  return { down: !j || j.rpc === false || j.low === true }
}

const run = (label, functionName, args, sig) => track(label, () => submit(functionName, args, sig))

const domain = () => ({ name: 'Holdfast', version: '1', chainId: chain.id, verifyingContract: D.vault })
const PAY = { Pay: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] }
const RECALL = { Recall: [{ name: 'id', type: 'uint256' }, { name: 'nonce', type: 'uint256' }] }
const UNFREEZE = { Unfreeze: [{ name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] }
const SETTINGS = { Settings: [{ name: 'instantCap', type: 'uint256' }, { name: 'recallWindow', type: 'uint256' }, { name: 'guardianPkHash', type: 'bytes32' }, { name: 'recoveryAddress', type: 'address' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] }
const GRANT = { GrantSession: [{ name: 'key', type: 'address' }, { name: 'budget', type: 'uint256' }, { name: 'expiry', type: 'uint256' }, { name: 'payees', type: 'address[]' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] }
const REVOKE = { RevokeSession: [{ name: 'key', type: 'address' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] }
const APPROVE = { Approve: [{ name: 'id', type: 'uint256' }, { name: 'nonce', type: 'uint256' }] }
const RESCUE = { Rescue: [{ name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] }
// vault nonces are a used-bitmap, so any unused number works
const freshNonce = () => BigInt(Date.now()) * 1000000n + BigInt(Math.floor(Math.random() * 1e6))
const soon = () => BigInt(Math.floor(Date.now() / 1000) + 3600)
const ownerSign = (types, message) => owner().signTypedData({ domain: domain(), types, primaryType: Object.keys(types)[0], message })

async function signPay(to, amount, nonce) {
  const message = { to, amount, nonce, deadline: soon() }
  return [message, await ownerSign(PAY, message)]
}

const outcome = (events, to, amount) => {
  const held = events.find(e => e.eventName === 'Held')
  return held ? { kind: 'held', to, amount, id: held.args.id, releaseAt: Number(held.args.releaseAt) } : { kind: 'instant', to, amount }
}

export async function pay(to, amount, label) {
  const [msg, sig] = await signPay(to, amount, freshNonce())
  const r = await run(`Pay ${fmt(amount)} to ${label || nameOf(to) || short(to)}`, 'execute', [msg], sig)
  return { ...outcome(r.events, to, amount), hash: r.hash }
}

// Q-Day beat: many signed intents fired back to back with consecutive nonces.
export async function drain(to, amount, count, onProgress) {
  const n0 = freshNonce(), sends = [], out = []
  let refused
  for (let i = 0; i < count; i++) {
    const [msg, sig] = await signPay(to, amount, n0 + BigInt(i))
    try { sends.push(await submit('execute', [msg], sig)) } catch (e) { proof(`Drain #${i + 1}`, null, 'failed', why(e)); throw e }
    onProgress?.(i + 1)
  }
  // one at a time, so a stuck one asks the screen once instead of 20 times; every one still lands in the proof log
  for (const [i, s] of sends.entries()) out.push(await track(`Drain #${i + 1}: ${fmt(amount)} to ${short(to)}`, () => s).catch(e => { refused ??= e }))
  if (refused) throw refused
  return out
}

export async function undo(id) {
  const nonce = freshNonce()
  return run('Undo held payment', 'recall', [id, nonce], await ownerSign(RECALL, { id, nonce }))
}

// ---------- assistant (agent session key) ----------
// The assistant's address: deployments (AGENT_ADDRESS at deploy time), else the last one granted in this browser.
export const agentKey = () => localStorage.getItem(storeKey('agentKey')) || D.agent || ''
export async function session(key) {
  const [budget, spent, expiry, , active, start] = await readVault('sessions', [key])
  return { key, budget, spent, left: budget > spent ? budget - spent : 0n, expiry: Number(expiry), active, start: Number(start) }
}
// Sessions granted but still in their safety wait: the guardian's cancel-all kills them if the owner didn't do it.
export async function waitingSessions() {
  const logs = await pub.getContractEvents({ address: D.vault, abi: vaultAbi, eventName: 'SessionGranted', fromBlock: BigInt(D.startBlock || 0) })
  const keys = [...new Set(logs.map(l => l.args.key))]
  const all = await Promise.all(keys.map(session))
  return all.filter(s => s.active && s.start * 1000 > chainNow())
}
// Vault events the guardian should hear about, from `fromBlock` on.
export const ALERTS = ['Held', 'AgentHeld', 'Approved', 'SessionGranted', 'SettingsQueued', 'RecoveryQueued']
export async function vaultAlerts(fromBlock, toBlock) {
  const logs = await pub.getContractEvents({ address: D.vault, abi: vaultAbi, fromBlock, toBlock })
  return logs.filter(l => ALERTS.includes(l.eventName))
}
// `payees`: the only addresses the assistant may pay at once; anyone else waits for the owner's OK.
export async function grantSession(key, budget, expiry, payees) {
  const m = { key, budget, expiry: BigInt(expiry), payees, nonce: freshNonce(), deadline: soon() }
  const r = await run(`Owner: let assistant ${short(key)} spend up to ${fmt(budget)}`, 'grantSession', [m.key, m.budget, m.expiry, m.payees, m.nonce, m.deadline], await ownerSign(GRANT, m))
  localStorage.setItem(storeKey('agentKey'), key)
  return r
}
export async function revokeSession(key) {
  const m = { key, nonce: freshNonce(), deadline: soon() }
  return run('Owner: stop the assistant', 'revokeSession', [m.key, m.nonce, m.deadline], await ownerSign(REVOKE, m))
}
// Approves an assistant payment: it then waits the recall window like any held payment (still undoable).
export async function approveHeld(id) {
  const nonce = freshNonce()
  const r = await run('Owner: approve assistant payment', 'approve', [id, nonce], await ownerSign(APPROVE, { id, nonce }))
  return Number(r.events.find(e => e.eventName === 'Approved').args.releaseAt)
}
// The text the assistant read before a payment. The agent saves it as agent/out/invoices/<invoiceHash>.txt (vite dev
// serves it at /agent/invoices/); `ok` = its keccak256 equals the invoiceHash the vault logged. By held id or by hash.
export async function invoiceOf({ id, hash }) {
  hash ??= (await pub.getContractEvents({ address: D.vault, abi: vaultAbi, eventName: 'AgentHeld', args: { id }, fromBlock: BigInt(D.startBlock || 0) })).at(-1)?.args.invoiceHash
  if (!hash) return null
  const r = await fetch(`/agent/invoices/${hash}.txt`).catch(() => null)
  if (!r?.ok || /html/.test(r.headers.get('content-type') || '')) return { hash, text: null }
  const bytes = new Uint8Array(await r.arrayBuffer())
  return { hash, text: new TextDecoder().decode(bytes), ok: keccak256(bytes) === hash }
}
// ERC-8004 link from the registry: { linked, agentId, live }
export async function agentOf(address) {
  const [linked, agentId, live] = await readReg('agentOf', [address])
  return { linked, agentId, live }
}
// The bill-pay agent's log (vite dev serves agent/out/log.jsonl at /agent/log.jsonl); absent = empty.
export async function agentLog() {
  if (!import.meta.env.DEV) return [] // only vite dev serves agent/out; hosted and docker builds have no log
  const r = await fetch('/agent/log.jsonl').catch(() => null)
  if (!r?.ok || /html/.test(r.headers.get('content-type') || '')) return [] // html = SPA fallback, no log
  return (await r.text()).split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)] } catch { return [] } })
}

// Sweeps the whole balance; the contract only ever pays the preset recovery address.
export async function rescue() {
  const m = { nonce: freshNonce(), deadline: soon() }
  return run('Send everything to recovery address', 'rescue', [m.nonce, m.deadline], await ownerSign(RESCUE, m))
}

// Scene 0: the owner deposits tUSD8 from their own wallet (owner pays gas). Only the mock token can be minted;
// real tUSD8 must already be in the owner wallet (faucet or a transfer).
export async function addMoney(amount) {
  if (D.mockToken) await direct(`Mint ${fmt(amount)} mock tUSD8 to the owner wallet`, D.tUSD8, tokenAbi, 'mint', [ownerAddress(), amount])
  const have = await rd(D.tUSD8, tokenAbi, 'balanceOf', [ownerAddress()])
  if (have < amount) throw new Error(`The owner wallet ${short(ownerAddress())} holds ${fmt(have)} tUSD8; send it ${fmt(amount)} first.`)
  await direct(`Owner: allow the vault to take ${fmt(amount)}`, D.tUSD8, tokenAbi, 'approve', [D.vault, amount])
  return direct(`Owner: deposit ${fmt(amount)} into the vault`, D.vault, vaultAbi, 'deposit', [amount])
}

// Direct call from the owner key to any contract (demo setup and refusal beats).
export async function direct(label, address, abi, functionName, args, { expectRevert } = {}) {
  let reason = null, code = null
  if (expectRevert) {
    try { await pub.simulateContract({ account: owner(), address, abi, functionName, args }) } catch (e) { reason = why(e); code = errorName(e) }
  }
  let hash
  try {
    // fixed gas skips estimation so a refused call still lands on chain with a hash
    hash = await wallet().writeContract({ address, abi, functionName, args, ...(expectRevert && { gas: 300000n }) })
  } catch (e) { proof(label, null, 'failed', why(e)); if (expectRevert) return { reason, code }; throw e }
  // sent once; a retry only looks again (a deposit has no nonce, so it is never resent)
  if (!expectRevert) return track(label, () => ({ hash }))
  const rc = await pub.waitForTransactionReceipt({ hash })
  proof(label, hash, rc.status === 'success' ? 'confirmed' : 'reverted', reason)
  return { hash, reason, code, status: rc.status }
}

// ---------- guardian (Lamport, one-time keys chained by seed) ----------
// VITE_DEMO_GUARDIAN_SEED (app/.env, gitignored) prefills a fresh browser, same demo-only caveat as the owner key.
export function guardianSeed() {
  let s = localStorage.getItem(storeKey('guardianSeed'))
  if (!s) localStorage.setItem(storeKey('guardianSeed'), (s = isKey(import.meta.env.VITE_DEMO_GUARDIAN_SEED) ? import.meta.env.VITE_DEMO_GUARDIAN_SEED : generatePrivateKey()))
  return s
}
export const setGuardianSeed = s => localStorage.setItem(storeKey('guardianSeed'), s)
export const guardianPkHash = () => genKeypair(guardianSeed()).pkHash
// Move this browser's seed forward to the key the vault trusts, if that key is ahead of it in the same chain.
export async function syncGuardianSeed() {
  const onChain = await readVault('guardianPkHash'), s = guardianSeed()
  if (/^0x0+$/.test(onChain) || genKeypair(s).pkHash.toLowerCase() === onChain.toLowerCase()) return onChain
  // the shared demo vault starts on key #0 of the demo seed, so it is on key #guardianNonce; else walk from this seed
  const base = sharedDemo ? import.meta.env.VITE_DEMO_GUARDIAN_SEED : null
  const found = catchUp(keccak256(s), onChain, base, base && await readVault('guardianNonce'))
  if (found) setGuardianSeed(found)
  return onChain
}
// Guardian on its own phone: keep this phone's key if it has one, else make a fresh random one (never the demo seed).
// Only the fingerprint (pkHash) is shown; the seed stays in this browser. shortcut: a browser that already rendered the
// Guardian screen with VITE_DEMO_GUARDIAN_SEED set keeps that demo seed; open the pair link first on a real guardian phone.
export function pairGuardianKey() {
  if (!isKey(localStorage.getItem(storeKey('guardianSeed')))) setGuardianSeed(generatePrivateKey())
  return guardianPkHash()
}
// Link the owner sends to the guardian's phone: this vault and chain, nothing secret.
export const pairLink = () => `${location.origin}${location.pathname}#pair?vault=${D.vault}&chain=${D.chainId}`
export const isFingerprint = h => isKey(h) && !/^0x0+$/.test(h)

// One Lamport key per action; the next key is derived from the seed so a failed attempt can be
// retried with the exact same message (same nonce, same next key) and nothing extra leaks.
// signOnce records the message per vault and key, and refuses a different one: the vault only accepts the key it
// trusts now, so the app can't skip to the next key on its own; the owner sets a new guardian key instead.
async function guardianSign(tag, message = next => readVault('guardianMessage', [tag, next])) {
  // the vault may trust a later key of this seed (a send landed after this browser gave up, or a shared demo seed was used elsewhere)
  await syncGuardianSeed()
  const seed = guardianSeed(), nextSeed = keccak256(seed)
  const key = genKeypair(seed), next = genKeypair(nextSeed)
  const m = await message(next.pkHash) // chainId, vault, guardianNonce, tag, nextPkHash (+ recovery fields)
  const { sig, otherHalves } = signOnce(localStorage, storeKey(`guardianSigned:${key.pkHash}`), key.sk, m, tag)
  return { args: [sig, otherHalves, next.pkHash], done: () => setGuardianSeed(nextSeed) }
}

// Owner signs updateSettings with the guardian's key fingerprint. A first guardian is "tightening", so the vault
// applies it at once; replacing an existing guardian waits the recall window. `pkHash`: a fingerprint pasted from the
// guardian's own phone (#pair); without it, the guardian key kept in this browser (demo).
export async function setupGuardian(pkHash = guardianPkHash()) {
  const [instantCap, recallWindow, recoveryAddress] = await Promise.all(['instantCap', 'recallWindow', 'recoveryAddress'].map(f => readVault(f)))
  const s = { instantCap, recallWindow, guardianPkHash: pkHash, recoveryAddress, nonce: freshNonce(), deadline: soon() }
  return run('Owner: set up guardian key', 'updateSettings', [s], await ownerSign(SETTINGS, s))
}

export async function guardianCancelAll() {
  const count = (await readVault('pendingIds')).length
  const g = await guardianSign('CANCEL_ALL')
  const r = await run('Guardian: cancel all & freeze', 'guardianCancelAll', g.args)
  g.done()
  return { ...r, count }
}

// Owner's half of a two-device unfreeze: a link for the guardian's phone. Valid a day, so the guardian has time.
export async function ownerUnfreezeLink() {
  const m = { nonce: freshNonce(), deadline: soon() + 23n * 3600n }
  return unfreezeLink(`${location.origin}${location.pathname}`, { ...m, sig: await ownerSign(UNFREEZE, m) })
}

// Unfreeze needs both keys. `approval` ({ nonce, deadline, sig } from the owner's link) comes from the owner's phone;
// without it, the demo holds both keys in this browser and signs both halves here.
export async function guardianUnfreeze(approval) {
  if (approval) {
    if (approval.deadline * 1000n < BigInt(chainNow())) throw new Error('This unfreeze link has expired. Ask the owner for a new one.')
    const signer = await recoverTypedDataAddress({ domain: domain(), types: UNFREEZE, primaryType: 'Unfreeze', message: { nonce: approval.nonce, deadline: approval.deadline }, signature: approval.sig })
    if (signer !== await readVault('owner')) throw new Error("This link wasn't signed by this account's owner. Ask the owner for a new one.")
  }
  const m = approval ?? { nonce: freshNonce(), deadline: soon() }
  const ownerSig = approval?.sig ?? await ownerSign(UNFREEZE, m)
  const g = await guardianSign('UNFREEZE')
  const r = await run('Owner + guardian unfreeze account', 'unfreeze', [m.nonce, m.deadline, ownerSig, ...g.args])
  g.done()
  return r
}

// ---------- owner recovery: the owner's recovery code + the guardian's Lamport key ----------
// The recovery code is a seed; secret i is keccak256(abi.encode(seed, i)) and the vault stores keccak256(secret).
// Each recovery spends one secret and commits to the next, so the same code covers every future recovery.
export const recoverySecret = (code, i) => keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }], [code, BigInt(i)]))
// Demo only, like VITE_DEMO_OWNER_PK: the code Seed committed to, shown once on the Owner screen.
export const demoRecoveryCode = () => isKey(import.meta.env.VITE_DEMO_OWNER_RECOVERY_SEED) ? import.meta.env.VITE_DEMO_OWNER_RECOVERY_SEED : null
// Which secret the vault expects now; null if the code doesn't belong to this account.
export async function recoveryIndex(code) {
  if (!isKey(code)) return null
  const h = await readVault('ownerRecoveryHash')
  for (let i = 0; i < 1000; i++) if (keccak256(recoverySecret(code, i)) === h) return i
  return null
}
// Frozen account, owner key lost or stolen: queues the move to a fresh owner key (applies after the recall window).
// shortcut: the demo makes the new owner key in this browser; on two phones the owner's new phone would make it and
// pass over only its address and the one-time secret. A pending key is reused so a retry signs the same message.
export async function recoverOwner(code) {
  const i = await recoveryIndex(code)
  if (i == null) throw new Error("That recovery code doesn't match this account.")
  let newKey = localStorage.getItem(storeKey('newOwnerKey'))
  if (!isKey(newKey)) localStorage.setItem(storeKey('newOwnerKey'), (newKey = generatePrivateKey()))
  const newOwner = privateKeyToAddress(newKey), nextHash = keccak256(recoverySecret(code, i + 1))
  const g = await guardianSign('RECOVER_OWNER', next => readVault('recoveryMessage', [newOwner, nextHash, next]))
  const r = await run(`Guardian + recovery code: move the account to new key ${short(newOwner)}`, 'recoverOwner', [newOwner, recoverySecret(code, i), nextHash, ...g.args])
  g.done()
  return r
}
export async function finishRecovery() {
  const r = await run('Recovery: the new key takes over', 'executeRecovery', [])
  const k = localStorage.getItem(storeKey('newOwnerKey'))
  if (isKey(k) && privateKeyToAddress(k) === await readVault('owner')) { setOwnerKey(k); localStorage.removeItem(storeKey('newOwnerKey')) }
  return r
}

// ---------- hooks ----------
export function usePoll(fn, ms = 4000) {
  const [state, set] = useState({})
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!ready) { set({ error: new Error('Not connected yet') }); return }
    let on = true
    const go = () => fn().then(value => on && set({ value }), error => on && set(s => ({ ...s, error })))
    go()
    const t = setInterval(go, ms)
    return () => { on = false; clearInterval(t) }
  }, [tick])
  return [state.value, state.error, () => setTick(t => t + 1)]
}

// Chain clock: a chain whose time runs ahead of this device (a local chain fast-forwarded in tests) moves "now"
// forward. Never backward: the latest block lags real time on an idle chain.
let skew = 0
export const chainNow = () => Date.now() + skew
const syncClock = () => pub.getBlock().then(b => { skew = Math.max(0, Number(b.timestamp) * 1000 - Date.now()) }, () => {})
if (ready) { syncClock(); setInterval(syncClock, 3000) }

export function useNow() {
  const [now, setNow] = useState(chainNow())
  useEffect(() => { const t = setInterval(() => setNow(chainNow()), 1000); return () => clearInterval(t) }, [])
  return now
}
