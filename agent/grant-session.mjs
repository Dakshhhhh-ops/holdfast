// Owner grants the agent key a session: budget 1.0 tUSD8, expires in 24h. Creates AGENT_PK in agent/.env if missing.
import { appendFileSync } from 'node:fs'
import { parseUnits, encodeFunctionData, getAddress } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { env, dep, abi, pub, explorerUrl, domain, randomNonce, deadline, submit } from './lib.mjs'

if (!env.AGENT_PK) { env.AGENT_PK = generatePrivateKey(); appendFileSync(new URL('.env', import.meta.url), `\nAGENT_PK=${env.AGENT_PK}\n`); console.log('created AGENT_PK in agent/.env') }
if (!env.OWNER_PK) throw new Error('OWNER_PK not set')
if (!dep.vault) throw new Error('no vault in app/src/deployments.json')
const key = privateKeyToAccount(env.AGENT_PK).address, owner = privateKeyToAccount(env.OWNER_PK)
const g = { key, budget: parseUnits('1', dep.decimals ?? 6), expiry: BigInt(Math.floor(Date.now() / 1000) + 86400), nonce: randomNonce(), deadline: deadline() }
const sig = await owner.signTypedData({ domain: domain(), primaryType: 'GrantSession', message: g, types: { GrantSession:
  ['address key', 'uint256 budget', 'uint256 expiry', 'uint256 nonce', 'uint256 deadline'].map(s => ({ type: s.split(' ')[0], name: s.split(' ')[1] })) } })
const vaultAbi = abi('HoldfastVault')
const data = encodeFunctionData({ abi: vaultAbi, functionName: 'grantSession', args: [g.key, g.budget, g.expiry, g.nonce, g.deadline, sig] })
await pub.call({ account: owner.address, to: dep.vault, data }) // throws with the revert reason before spending gas
const hash = await submit(owner, getAddress(dep.vault), data)
const rc = await pub.waitForTransactionReceipt({ hash })
console.log(`grantSession for agent ${key}: ${rc.status}\n  ${explorerUrl(hash)}`)
const [budget, spent, expiry, , active, start] = await pub.readContract({ address: dep.vault, abi: vaultAbi, functionName: 'sessions', args: [key] })
console.log(`session: budget ${budget}, spent ${spent}, active ${active}, expires ${new Date(Number(expiry) * 1000).toISOString()}`)
console.log(`starts ${new Date(Number(start) * 1000).toISOString()}: a grant waits out the vault's recall window, so the guardian can cancel a grant it didn't expect`)
