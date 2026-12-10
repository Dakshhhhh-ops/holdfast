// Live proof of the 4337 path: pays 0.01 from the demo vault to the test stranger, then recalls it, both through a
// relayer running with SUBMIT_MODE=4337. Needs OWNER_PK (the demo vault owner) in the root .env.
// Run: node aa-demo.mjs [relayerUrl=http://127.0.0.1:8787] [payTxHash: skip the payment, recall the one held in this tx]
import { readFileSync } from 'node:fs'
import { encodeFunctionData, keccak256, toHex, parseEventLogs } from 'viem'
import { privateKeyToAccount, privateKeyToAddress } from 'viem/accounts'

for (const f of ['.env', '../.env']) try { process.loadEnvFile(new URL(f, import.meta.url)) } catch {}
const URL_ = process.argv[2] || 'http://127.0.0.1:8787'
const D = JSON.parse(readFileSync(new URL('../app/src/deployments.json', import.meta.url)))
const abi = JSON.parse(readFileSync(new URL('../app/src/abi/HoldfastVault.json', import.meta.url)))
const vaultAbi = abi.abi ?? abi
const owner = privateKeyToAccount(process.env.OWNER_PK)
const stranger = D.bankSecurity || privateKeyToAddress(keccak256(toHex('holdfast-demo-bank-security'))) // same as app/src/lib.js
const domain = { name: 'Holdfast', version: '1', chainId: D.chainId, verifyingContract: D.vault }
const nonce = () => BigInt(Date.now()) * 1000000n + BigInt(Math.floor(Math.random() * 1e6))

async function relay(functionName, args) {
  const r = await fetch(`${URL_}/execute`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ to: D.vault, data: encodeFunctionData({ abi: vaultAbi, functionName, args }) }) })
  const j = await r.json()
  console.log(functionName, r.status, JSON.stringify(j))
  if (!r.ok || j.status !== 'confirmed') throw new Error(`${functionName} not confirmed`)
  return j
}

const msg = { to: stranger, amount: 10_000n, nonce: nonce(), deadline: BigInt(Math.floor(Date.now() / 1000) + 3600) } // 0.01 at 6 decimals
const paySig = await owner.signTypedData({ domain, primaryType: 'Pay', message: msg,
  types: { Pay: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] } })
const paid = process.argv[3] ? { hash: process.argv[3] } : await relay('execute', [msg, paySig])

let rc // the public RPC can lag the bundler's node by a few seconds
for (let i = 0; i < 20 && !rc?.result; i++, await new Promise(r => setTimeout(r, 2000))) rc = await (await fetch(D.rpc, { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getTransactionReceipt', params: [paid.hash] }) })).json().catch(() => null)
const held = parseEventLogs({ abi: vaultAbi, eventName: 'Held', logs: rc.result.logs, strict: false })[0]
if (!held) throw new Error('payment was not held (stranger already trusted?)')
console.log(`held id ${held.args.id}, releaseAt ${held.args.releaseAt}`)

const n = nonce()
const recallSig = await owner.signTypedData({ domain, primaryType: 'Recall', message: { id: held.args.id, nonce: n },
  types: { Recall: [{ name: 'id', type: 'uint256' }, { name: 'nonce', type: 'uint256' }] } })
await relay('recall', [held.args.id, n, recallSig])
