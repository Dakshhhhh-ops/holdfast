import { useEffect, useState } from 'react'
import {
  createPublicClient, createWalletClient, http, defineChain, isAddress, parseEventLogs, nonceManager,
  keccak256, toHex, formatUnits, parseUnits,
} from 'viem'
import { privateKeyToAccount, generatePrivateKey, privateKeyToAddress } from 'viem/accounts'
import D from './deployments.json'
import vaultJson from './abi/HoldfastVault.json'
import regJson from './abi/PayeeBondRegistry.json'
import tokenJson from './abi/MockTUSD8.json'
import { genKeypair, sign } from './lamport.js'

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
  id: D.chainId || 1, name: 'Aevum testnet',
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
export const why = e => e?.cause?.data?.errorName || e?.shortMessage || e?.message || String(e)

// demo-only stand-ins for the scam "Bank Security" account and the Q-Day thief
export const bankSecurity = D.bankSecurity || privateKeyToAddress(keccak256(toHex('holdfast-demo-bank-security')))
export const thief = D.thief || privateKeyToAddress(keccak256(toHex('holdfast-demo-thief')))

// ---------- owner key (demo: kept in this browser) ----------
export function ownerKey() {
  let k = localStorage.getItem('hf.ownerKey')
  if (!k) localStorage.setItem('hf.ownerKey', (k = generatePrivateKey()))
  return k
}
export const setOwnerKey = k => localStorage.setItem('hf.ownerKey', k)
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
  return { registered: p.addr.toLowerCase() === address.toLowerCase(), name: p.name, bond: p.bond, capacity, custodial: p.custodial, unbonding: Number(p.unbondAt) > 0 }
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
async function submit(functionName, args, sig) {
  if (RELAYER) {
    const r = await fetch(`${RELAYER}/execute`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ vault: D.vault, method: functionName, args, sig }, (_, v) => typeof v === 'bigint' ? v.toString() : v),
    })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.hash) throw new Error(j.error || `Relayer said ${r.status}`)
    return j.hash
  }
  return wallet().writeContract({ address: D.vault, abi: vaultAbi, functionName, args: sig ? [...args, sig] : args })
}

async function confirm(label, hash) {
  const rc = await pub.waitForTransactionReceipt({ hash })
  proof(label, hash, rc.status === 'success' ? 'confirmed' : 'reverted')
  if (rc.status !== 'success') throw Object.assign(new Error('The network refused it.'), { hash })
  return { hash, events: parseEventLogs({ abi: vaultAbi, logs: rc.logs }) }
}

async function run(label, functionName, args, sig) {
  let hash
  try { hash = await submit(functionName, args, sig) } catch (e) { proof(label, null, 'failed', why(e)); throw e }
  return confirm(label, hash)
}

const domain = () => ({ name: 'Holdfast', version: '1', chainId: chain.id, verifyingContract: D.vault })
const PAY = { Pay: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] }
const RECALL = { Recall: [{ name: 'id', type: 'uint256' }, { name: 'nonce', type: 'uint256' }] }
const UNFREEZE = { Unfreeze: [{ name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] }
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
  const n0 = freshNonce(), hashes = []
  for (let i = 0; i < count; i++) {
    const [msg, sig] = await signPay(to, amount, n0 + BigInt(i))
    try { hashes.push(await submit('execute', [msg], sig)) } catch (e) { proof(`Drain #${i + 1}`, null, 'failed', why(e)); throw e }
    onProgress?.(i + 1)
  }
  return Promise.all(hashes.map((h, i) => confirm(`Drain #${i + 1}: ${fmt(amount)} to ${short(to)}`, h)))
}

export async function undo(id) {
  const nonce = freshNonce()
  return run('Undo held payment', 'recall', [id, nonce], await ownerSign(RECALL, { id, nonce }))
}

// Sweeps the whole balance; the contract only ever pays the preset recovery address.
export async function rescue() {
  const m = { nonce: freshNonce(), deadline: soon() }
  return run('Send everything to recovery address', 'rescue', [m.nonce, m.deadline], await ownerSign(RESCUE, m))
}

// Direct call from the owner key to any contract (demo setup and refusal beats).
export async function direct(label, address, abi, functionName, args, { expectRevert } = {}) {
  let reason = null
  if (expectRevert) {
    try { await pub.simulateContract({ account: owner(), address, abi, functionName, args }) } catch (e) { reason = why(e) }
  }
  let hash
  try {
    // fixed gas skips estimation so a refused call still lands on chain with a hash
    hash = await wallet().writeContract({ address, abi, functionName, args, ...(expectRevert && { gas: 300000n }) })
  } catch (e) { proof(label, null, 'failed', why(e)); if (expectRevert) return { reason }; throw e }
  const rc = await pub.waitForTransactionReceipt({ hash })
  proof(label, hash, rc.status === 'success' ? 'confirmed' : 'reverted', reason)
  if (!expectRevert && rc.status !== 'success') throw new Error('The network refused it.')
  return { hash, reason, status: rc.status }
}

// ---------- guardian (Lamport, one-time keys chained by seed) ----------
export function guardianSeed() {
  let s = localStorage.getItem('hf.guardianSeed')
  if (!s) localStorage.setItem('hf.guardianSeed', (s = generatePrivateKey()))
  return s
}
export const setGuardianSeed = s => localStorage.setItem('hf.guardianSeed', s)
export const guardianPkHash = () => genKeypair(guardianSeed()).pkHash

// One Lamport key per action; the next key is derived from the seed so a failed attempt can be
// retried with the exact same message (same nonce, same next key) and nothing extra leaks.
async function guardianSign(tag) {
  const seed = guardianSeed(), nextSeed = keccak256(seed)
  const next = genKeypair(nextSeed)
  const m = await readVault('guardianMessage', [tag, next.pkHash]) // chainId, vault, guardianNonce, tag, nextPkHash
  const { sig, otherHalves } = sign(genKeypair(seed).sk, m)
  return { args: [sig, otherHalves, next.pkHash], done: () => setGuardianSeed(nextSeed) }
}

export async function guardianCancelAll() {
  const count = (await readVault('pendingIds')).length
  const g = await guardianSign('CANCEL_ALL')
  const r = await run('Guardian: cancel all & freeze', 'guardianCancelAll', g.args)
  g.done()
  return { ...r, count }
}

// Unfreeze needs both keys. shortcut: demo holds owner and guardian keys in this browser, so the
// guardian tap signs both halves; separate devices would pass the owner signature over (QR/link).
export async function guardianUnfreeze() {
  const m = { nonce: freshNonce(), deadline: soon() }
  const ownerSig = await ownerSign(UNFREEZE, m)
  const g = await guardianSign('UNFREEZE')
  const r = await run('Owner + guardian unfreeze account', 'unfreeze', [m.nonce, m.deadline, ownerSig, ...g.args])
  g.done()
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

export function useNow() {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  return now
}
