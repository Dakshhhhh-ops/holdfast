// Registers the bill-pay agent in QDay's ERC-8004 Identity Registry on Aevum; owner (= agentWallet) is the agent key.
// --dry-run: eth_call simulation from a random address, nothing sent.
import { writeFileSync, mkdirSync } from 'node:fs'
import { parseAbi, parseEventLogs, encodeFunctionData, decodeFunctionResult } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { env, pub, explorerUrl, submit } from './lib.mjs'

const REGISTRY = '0xF45E7f39Caba1d2055f613970575a7e7069636Be'
const abi = parseAbi(['function register(string agentURI) returns (uint256)', 'function getAgentWallet(uint256 agentId) view returns (address)', 'event Registered(uint256 indexed agentId, string agentURI, address indexed owner)'])
const card = { type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1', name: 'Holdfast Bill-Pay Agent', description: 'Reads bills and pays them from a Holdfast vault with a scoped, owner-granted session key. Unverified payees wait for owner approval.', active: true }
const agentURI = `data:application/json;base64,${Buffer.from(JSON.stringify(card)).toString('base64')}`
const data = encodeFunctionData({ abi, functionName: 'register', args: [agentURI] })

if (process.argv.includes('--dry-run')) {
  const from = privateKeyToAccount(generatePrivateKey()).address
  const { data: ret } = await pub.call({ account: from, to: REGISTRY, data })
  console.log(`simulated register() from ${from}: would mint agentId ${decodeFunctionResult({ abi, functionName: 'register', data: ret })}`)
} else {
  const agent = privateKeyToAccount(env.AGENT_PK)
  const hash = await submit(agent, REGISTRY, data)
  const rc = await pub.waitForTransactionReceipt({ hash })
  const agentId = parseEventLogs({ abi, logs: rc.logs, eventName: 'Registered' })[0].args.agentId
  const wallet = await pub.readContract({ address: REGISTRY, abi, functionName: 'getAgentWallet', args: [agentId] })
  mkdirSync(new URL('out/', import.meta.url), { recursive: true })
  writeFileSync(new URL('out/identity.json', import.meta.url), JSON.stringify({ agentId: Number(agentId), registry: REGISTRY, owner: agent.address, agentWallet: wallet, txHash: hash, explorerUrl: explorerUrl(hash) }, null, 2))
  console.log(`agentId ${agentId}  tx ${explorerUrl(hash)}\ngetAgentWallet == agent key: ${wallet === agent.address ? 'yes' : `NO (${wallet})`}`)
}
