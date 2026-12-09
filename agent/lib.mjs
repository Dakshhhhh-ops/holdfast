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
export const explorerUrl = hash => `${(dep.explorer || 'https://explorer-test.qday.info').replace(/\/$/, '')}/tx/${hash}`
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
