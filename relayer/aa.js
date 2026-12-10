// Opt-in ERC-4337 submit path (SUBMIT_MODE=4337). The vault calldata is unchanged: it is wrapped in
// RelayAccount.execute(vault, 0, data) and sent as a v0.7 user operation through Aevum's EntryPoint and bundler.
// Gas comes from the account's own tQDAY (no paymaster is published for Aevum; see docs/aevum.md).
import { createPublicClient, http, encodeFunctionData, decodeFunctionData, parseEventLogs, isAddressEqual } from 'viem'
import { toSmartAccount, entryPoint07Abi, entryPoint07Address, getUserOperationHash, createBundlerClient } from 'viem/account-abstraction'

export const ENTRY_POINT = entryPoint07Address // 0x0000000071727De22E5E9d8BAf0edAc6f37da032, has code on Aevum
export const accountAbi = [
  { type: 'function', name: 'execute', stateMutability: 'nonpayable', inputs: [{ name: 'to', type: 'address' }, { name: 'value', type: 'uint256' }, { name: 'data', type: 'bytes' }], outputs: [] },
  { type: 'function', name: 'owner', stateMutability: 'view', inputs: [], outputs: [{ type: 'address' }] },
]
// Any 65-byte signature with a low s: the account returns SIG_VALIDATION_FAILED for it instead of reverting, so estimation works.
const STUB_SIG = '0xffffffffffffffffffffffffffffffff000000000000000000000000000000007aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa1c'

// RelayAccount at `address`, signed by `owner` (the relayer key). Deployed once by aa-deploy.mjs, so no factory/initCode.
export function relayAccount({ client, owner, address }) {
  return toSmartAccount({
    client,
    entryPoint: { abi: entryPoint07Abi, address: ENTRY_POINT, version: '0.7' },
    getAddress: async () => address,
    getFactoryArgs: async () => ({ factory: undefined, factoryData: undefined }),
    encodeCalls: async calls => {
      if (calls.length !== 1) throw new Error('RelayAccount sends one call per user operation')
      const [c] = calls
      return encodeFunctionData({ abi: accountAbi, functionName: 'execute', args: [c.to, c.value ?? 0n, c.data ?? '0x'] })
    },
    decodeCalls: async data => {
      const { args: [to, value, d] } = decodeFunctionData({ abi: accountAbi, data })
      return [{ to, value, data: d }]
    },
    // key 0: one sequential nonce lane (viem's default key is time-based); the relayer sends one op at a time anyway
    getNonce: () => client.readContract({ address: ENTRY_POINT, abi: entryPoint07Abi, functionName: 'getNonce', args: [address, 0n] }),
    getStubSignature: async () => STUB_SIG,
    signMessage: ({ message }) => owner.signMessage({ message }),
    signTypedData: p => owner.signTypedData(p),
    signUserOperation: async ({ chainId = client.chain.id, ...op }) =>
      owner.signMessage({ message: { raw: getUserOperationHash({ chainId, entryPointAddress: ENTRY_POINT, entryPointVersion: '0.7', userOperation: { ...op, sender: address } }) } }),
  })
}

// The handleOps tx can succeed while the vault call inside it reverted: the truth is UserOperationEvent.success.
// Returns the receipt with status taken from our account's UserOperationEvent, or unchanged if it has none.
export function aaStatus(rc, sender) {
  if (!rc?.logs) return rc
  const ev = parseEventLogs({ abi: entryPoint07Abi, eventName: 'UserOperationEvent', logs: rc.logs, strict: false })
    .find(l => isAddressEqual(l.address, ENTRY_POINT) && l.args.sender && isAddressEqual(l.args.sender, sender))
  return ev ? { ...rc, status: ev.args.success ? 'success' : 'reverted', userOpHash: ev.args.userOpHash } : rc
}

// rundler (QDay's bundler) refuses a priority fee under its floor; it publishes the floor at rundler_maxPriorityFeePerGas.
export async function fees(pub, bundlerRpc) {
  const [prio, block] = await Promise.all([bundlerRpc('rundler_maxPriorityFeePerGas', []), pub.getBlock()])
  const maxPriorityFeePerGas = BigInt(prio) * 12n / 10n // +20% headroom over the floor
  return { maxPriorityFeePerGas, maxFeePerGas: (block.baseFeePerGas ?? 0n) * 2n + maxPriorityFeePerGas }
}

export function makeAA({ chain, owner, account: address, bundlerUrl, rpcUrl }) {
  const pub = createPublicClient({ chain, transport: http(rpcUrl, { retryCount: 2 }) })
  const btransport = http(bundlerUrl, { retryCount: 0, timeout: 15_000 })
  const bundler = createBundlerClient({ client: pub, transport: btransport, chain })
  const bundlerRpc = (method, params) => bundler.request({ method, params })
  const acct = relayAccount({ client: pub, owner, address }) // a promise; awaited per use
  return {
    address,
    bundler,
    // Prepared + signed locally, so the user operation hash is known before it is sent; a retry resends the same op.
    async prepare(to, data) {
      const account = await acct
      const op = await bundler.prepareUserOperation({ account, calls: [{ to, data }], ...(await fees(pub, bundlerRpc)) })
      op.signature = await account.signUserOperation(op)
      return { op, userOpHash: getUserOperationHash({ chainId: chain.id, entryPointAddress: ENTRY_POINT, entryPointVersion: '0.7', userOperation: op }) }
    },
    send: ({ account: _, ...op }) => bundler.sendUserOperation({ entryPointAddress: ENTRY_POINT, ...op }),
    receipt: (hash, timeout) => bundler.waitForUserOperationReceipt({ hash, timeout, pollingInterval: 1_000 }),
    lookup: hash => bundler.getUserOperationReceipt({ hash }),
  }
}
