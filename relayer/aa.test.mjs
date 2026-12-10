// Unit tests for the opt-in 4337 path (no chain, no bundler). Run: node --test aa.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPublicClient, custom, defineChain, decodeFunctionData, encodeAbiParameters, encodeEventTopics, recoverMessageAddress, padHex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { entryPoint07Abi, getUserOperationHash } from 'viem/account-abstraction'
import { relayAccount, aaStatus, fees, accountAbi, ENTRY_POINT } from './aa.js'

const chain = defineChain({ id: 44005, name: 't', nativeCurrency: { name: 't', symbol: 't', decimals: 18 }, rpcUrls: { default: { http: ['http://x.invalid'] } } })
const owner = privateKeyToAccount(generatePrivateKey())
const ADDR = '0x8B6C5036A036642F745426eb30d6c6792648e70A', VAULT = '0x94a12f588a4c3918a5c9BA39C00c59e029920c0A'
const client = createPublicClient({ chain, transport: custom({ request: async ({ method }) => {
  if (method === 'eth_chainId') return '0xabe5'
  if (method === 'eth_getBlockByNumber') return { baseFeePerGas: '0x7', number: '0x1', timestamp: '0x1', transactions: [] }
  throw new Error(`unexpected ${method}`)
} }) })

test('encodeCalls wraps the unchanged vault calldata in execute(vault, 0, data)', async () => {
  const acct = await relayAccount({ client, owner, address: ADDR })
  const data = await acct.encodeCalls([{ to: VAULT, data: '0x0dd43934beef' }])
  const { functionName, args } = decodeFunctionData({ abi: accountAbi, data })
  assert.equal(functionName, 'execute')
  assert.deepEqual(args, [VAULT, 0n, '0x0dd43934beef'])
  assert.deepEqual(await acct.decodeCalls(data), [{ to: VAULT, value: 0n, data: '0x0dd43934beef' }])
  await assert.rejects(acct.encodeCalls([{ to: VAULT }, { to: VAULT }]), /one call/)
})

test('signUserOperation is the relayer key over the v0.7 user operation hash (what RelayAccount checks)', async () => {
  const acct = await relayAccount({ client, owner, address: ADDR })
  const op = { sender: ADDR, nonce: 3n, callData: '0x', callGasLimit: 1n, verificationGasLimit: 2n, preVerificationGas: 3n, maxFeePerGas: 4n, maxPriorityFeePerGas: 5n, signature: '0x' }
  const sig = await acct.signUserOperation(op)
  const h = getUserOperationHash({ chainId: 44005, entryPointAddress: ENTRY_POINT, entryPointVersion: '0.7', userOperation: op })
  assert.equal(await recoverMessageAddress({ message: { raw: h }, signature: sig }), owner.address)
  const stub = await acct.getStubSignature()
  assert.equal(stub.length, 132) // 65 bytes: the bundler rejects anything else as invalid params
})

const userOpEvent = (sender, success) => ({
  address: ENTRY_POINT,
  topics: encodeEventTopics({ abi: entryPoint07Abi, eventName: 'UserOperationEvent', args: { userOpHash: padHex('0x01'), sender, paymaster: '0x0000000000000000000000000000000000000000' } }),
  data: encodeAbiParameters([{ type: 'uint256' }, { type: 'bool' }, { type: 'uint256' }, { type: 'uint256' }], [0n, success, 1n, 1n]),
})

test('aaStatus takes status from our UserOperationEvent, not from the handleOps tx', () => {
  const ok = { status: 'success', logs: [userOpEvent(ADDR, true)] }
  const bad = { status: 'success', logs: [userOpEvent(ADDR, false)] }
  assert.equal(aaStatus(ok, ADDR).status, 'success')
  assert.equal(aaStatus(ok, ADDR).userOpHash, padHex('0x01'))
  assert.equal(aaStatus(bad, ADDR).status, 'reverted')
  const other = { status: 'success', logs: [userOpEvent(VAULT, false)] } // someone else's op in the same bundle
  assert.equal(aaStatus(other, ADDR).status, 'success')
  assert.equal(aaStatus(null, ADDR), null)
})

test('fees clear the bundler floor and the base fee', async () => {
  const f = await fees(client, async m => { assert.equal(m, 'rundler_maxPriorityFeePerGas'); return '0x4e19' })
  assert.equal(f.maxPriorityFeePerGas, 0x4e19n * 12n / 10n)
  assert.equal(f.maxFeePerGas, 14n + f.maxPriorityFeePerGas)
})
