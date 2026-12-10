// One-time setup for SUBMIT_MODE=4337: deploys RelayAccount (contracts/aa) owned by RELAYER_PK and sends it tQDAY for gas.
// Build first: cd contracts && forge build. Run: node aa-deploy.mjs [fundTQDAY=0.05]. Prints the AA_ACCOUNT value.
// Skips the deploy when AA_ACCOUNT is already set and has code (then it only tops up).
import { readFileSync } from 'node:fs'
import { createWalletClient, createPublicClient, http, defineChain, parseEther, formatEther, isAddress } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { ENTRY_POINT } from './aa.js'

for (const f of ['.env', '../.env']) try { process.loadEnvFile(new URL(f, import.meta.url)) } catch {}
const env = process.env, RPC = env.RPC_URL || 'https://rpc-test.qday.info'
const chain = defineChain({ id: Number(env.CHAIN_ID || 44005), name: 'QDay Aevum Testnet', nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } })
const owner = privateKeyToAccount(env.RELAYER_PK)
const transport = http(RPC, { retryCount: 3, timeout: 20_000 })
const wallet = createWalletClient({ account: owner, chain, transport }), pub = createPublicClient({ chain, transport })
const art = JSON.parse(readFileSync(new URL('../contracts/out/RelayAccount.sol/RelayAccount.json', import.meta.url)))

let address = isAddress(env.AA_ACCOUNT || '') && (await pub.getCode({ address: env.AA_ACCOUNT })) ? env.AA_ACCOUNT : null
if (!address) {
  const hash = await wallet.deployContract({ abi: art.abi, bytecode: art.bytecode.object, args: [owner.address, ENTRY_POINT] })
  const rc = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 })
  address = rc.contractAddress
  console.log(`deployed RelayAccount ${address} (owner ${owner.address}) tx ${hash}`)
}
const fund = parseEther(process.argv[2] || '0.05')
if (fund > 0n) {
  const hash = await wallet.sendTransaction({ to: address, value: fund })
  await pub.waitForTransactionReceipt({ hash, timeout: 120_000 })
  console.log(`funded ${formatEther(fund)} tQDAY tx ${hash}`)
}
console.log(`account balance ${formatEther(await pub.getBalance({ address }))} tQDAY`)
console.log(`AA_ACCOUNT=${address}`)
