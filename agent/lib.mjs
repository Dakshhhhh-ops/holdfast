// Shared chain setup for the agent scripts. agent/.env first, then the root .env; real env vars win over both.
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { createPublicClient, createWalletClient, http, defineChain } from 'viem'

for (const f of ['.env', '../.env']) try { process.loadEnvFile(new URL(f, import.meta.url)) } catch {}
export const env = process.env
const json = p => JSON.parse(readFileSync(new URL(p, import.meta.url)))
export const dep = env.DEPLOYMENTS ? JSON.parse(readFileSync(env.DEPLOYMENTS)) : json('../app/src/deployments.json') // DEPLOYMENTS: e.g. a local anvil file
export const abi = name => { const j = json(`../app/src/abi/${name}.json`); return j.abi ?? j } // read at runtime, so ABIs regenerated after a contract change are picked up
const RPC = env.RPC_URL || dep.rpc || 'https://rpc-test.qday.info'
export const chain = defineChain({ id: Number(env.CHAIN_ID || dep.chainId || 44005), name: 'QDay Aevum Testnet', nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } })
export const pub = createPublicClient({ chain, transport: http(RPC) })
// a local chain has no explorer: show the bare hash rather than an Aevum link that leads nowhere
const EXPLORER = (dep.explorer ?? (dep.chainId === 44005 ? 'https://explorer-test.qday.info' : '')).replace(/\/$/, '')
export const explorerUrl = hash => EXPLORER ? `${EXPLORER}/tx/${hash}` : hash
export const domain = () => ({ name: 'Holdfast', version: '1', chainId: chain.id, verifyingContract: dep.vault })
export const randomNonce = () => BigInt('0x' + randomBytes(32).toString('hex'))
export const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 3600)
const fields = list => list.map(s => ({ type: s.split(' ')[0], name: s.split(' ')[1] }))
// EIP-712 types, field for field as in HoldfastVault.sol (lib.test.mjs checks them against the contract source)
export const types = {
  SessionPay: fields(['address to', 'uint256 amount', 'uint256 nonce', 'uint256 deadline', 'bytes32 invoiceHash']),
  GrantSession: fields(['address key', 'uint256 budget', 'uint256 expiry', 'address[] payees', 'uint256 nonce', 'uint256 deadline']),
}

// Direct from `account` if it has gas, else through the relayer. `gas` fixed = send even if it will revert.
export async function submit(account, to, data, gas) {
  if (await pub.getBalance({ address: account.address }) > 0n)
    return createWalletClient({ account, chain, transport: http(RPC) }).sendTransaction({ to, data, gas })
  if (!env.RELAYER_URL) throw new Error(`${account.address} has no gas and RELAYER_URL is not set`)
  const r = await fetch(`${env.RELAYER_URL.replace(/\/$/, '')}/execute`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ to, data }) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j.hash) throw new Error(`relayer ${r.status}: ${j.error ?? 'no hash'}`)
  return j.hash
}

// A resend with a new date line or footer has new bytes (new invoiceHash) but the same bill: same payee, reference
// and amount. Key on those, folded (case, spaces, punctuation, trailing zeros). No reference: can't tell, null.
const fold = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
export function billKey({ payeeName, invoiceRef, amount }) {
  const ref = fold(invoiceRef)
  return ref ? `${fold(payeeName)}|${ref}|${String(amount).replace(/^0+(?=\d)/, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')}` : null
}

// Pre-pay checks: plain reasons for the owner, from what the vault, registry and bills ledger already know. They only
// explain; the vault still decides. ok: true passed, false failed, null could not check. Facts left undefined (dry
// run, failed chain read) come out as null.
const amt = s => Number(String(s).replace(/,/g, ''))
export function lastPaid(bills, payeeName) {
  const p = fold(payeeName) + '|'
  const hits = Object.entries(bills ?? {}).filter(([k, b]) => k.startsWith(p) && /^paid/.test(b.outcome ?? ''))
  hits.sort((a, b) => String(a[1].ts).localeCompare(String(b[1].ts)))
  const h = hits.at(-1)
  return h ? { ...h[1], amount: h[0].split('|')[2] } : null
}
export function checkBill({ x, registered, listed, eligible, last, seen, key }) {
  const to = x.address ?? registered, unread = registered === undefined
  const c = (name, ok, note) => ({ name, ok, note })
  return [
    c('listed', unread || !to ? null : !!listed,
      unread ? 'not checked (no chain read)' : !to ? 'no address to check' : listed ? `${to} is in this session's payee list` : `${to} is not in this session's payee list: the vault holds it for the owner`),
    c('bonded', unread || !to ? null : !!eligible,
      unread ? 'not checked (no chain read)' : !to ? 'no address to check' : eligible ? `bond covers ${x.amount} tUSD8 now (the owner's instant cap still applies)` : `no bond capacity for ${x.amount} tUSD8 at ${to}: not instant`),
    c('address', unread ? null : !!registered && to === registered,
      unread ? 'not checked (no chain read)'
        : !registered ? `"${x.payeeName}" is not a registered payee`
        : !x.address ? `invoice gives no address; using the registered one ${registered}`
        : to === registered ? `invoice address matches the registered one` : `invoice address ${x.address} differs from the registered ${registered}`),
    c('amount', last ? amt(x.amount) <= 2 * amt(last.amount) : null,
      !last ? `no earlier paid bill from "${x.payeeName}" to compare`
        : amt(x.amount) <= 2 * amt(last.amount) ? `${x.amount} tUSD8; last paid ${last.amount} (${last.invoice})`
        : `${x.amount} tUSD8 is more than twice the last paid ${last.amount} (${last.invoice})`),
    c('resend', key ? !seen : null,
      !key ? 'no invoice reference: cannot check for a resend' : seen ? `same payee, reference and amount as ${seen.invoice} (${seen.outcome})` : 'not seen before'),
  ]
}
