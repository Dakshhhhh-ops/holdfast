// One-time setup of the dedicated drill vault (re-running only does what is missing):
//   owner creates a vault via the factory (short recall window, guardian = first one-time Lamport key)
//   -> deposit a small amount -> grant the agent session -> write drill/state.json.
// Usage: node setup.mjs            (reads drill/.env; see .env.example)
//        node setup.mjs --new      make a fresh vault even if state.json already has one
import { keccak256, concat, toHex, encodeAbiParameters, formatEther } from 'viem'
import {
  D, CFG, CHAIN_ID, pub, owner, agent, relayer, factoryAbi, vaultAbi, tokenAbi, genKeypair, guardianSeedAt, GUARDIAN_SEED,
  recoveryAddr, loadState, saveState, send, money, txUrl, addrUrl, syncGuardian, STATE_FILE, chainNow,
} from './lib.mjs'
import { grantAgentSession, agentSession } from './session.mjs'

const log = (what, r) => console.log(`  ${what}${r?.hash ? `\n    ${r.hash}${txUrl(r.hash) ? `  ${txUrl(r.hash)}` : ''}` : ''}`)

const got = await pub.getChainId()
if (got !== CHAIN_ID) throw new Error(`RPC is chain ${got}, expected ${CHAIN_ID}`)

let state = loadState()
const hasCode = async a => !!a && ((await pub.getCode({ address: a })) ?? '0x') !== '0x'
const reuse = state && !process.argv.includes('--new') && state.chainId === CHAIN_ID && state.owner === owner.address && await hasCode(state.vault)

if (!reuse) {
  // A fresh vault never reuses a one-time guardian key an older drill vault already trusted.
  const guardianIndex = state?.chainId === CHAIN_ID && state.guardianIndex != null ? state.guardianIndex + 1 : 0
  const recSeed = keccak256(concat([GUARDIAN_SEED, toHex('drill-owner-recovery')]))
  const ownerRecoveryHash = keccak256(keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }], [recSeed, 0n])))
  console.log(`creating drill vault (recall window ${CFG.recallWindow}s, guardian key #${guardianIndex}) ...`)
  const r = await send(owner, D.factory, factoryAbi, 'createVault',
    [owner.address, CFG.instantCap, CFG.recallWindow, genKeypair(guardianSeedAt(guardianIndex)).pkHash, recoveryAddr, ownerRecoveryHash])
  const ev = r.events.find(e => e.eventName === "VaultCreated")
  state = { chainId: CHAIN_ID, vault: ev.args.vault, owner: owner.address, agent: agent.address, guardianIndex, createdAt: new Date().toISOString(), runs: 0 }
  saveState(state)
  log(`createVault -> ${state.vault}`, r)
} else {
  console.log(`reusing drill vault ${state.vault}`)
  await syncGuardian(state)
}
const { vault } = state

// deposit up to CFG.deposit
const bal = await pub.readContract({ address: D.tUSD8, abi: tokenAbi, functionName: 'balanceOf', args: [vault] })
if (bal < CFG.deposit) {
  const amount = CFG.deposit - bal
  if (D.mockToken) log(`mint ${money(amount)} mock tUSD8 to owner`, await send(owner, D.tUSD8, tokenAbi, 'mint', [owner.address, amount]))
  const have = await pub.readContract({ address: D.tUSD8, abi: tokenAbi, functionName: 'balanceOf', args: [owner.address] })
  if (have < amount) throw new Error(`owner ${owner.address} holds ${money(have)} tUSD8, needs ${money(amount)} for the deposit`)
  log(`approve ${money(amount)}`, await send(owner, D.tUSD8, tokenAbi, 'approve', [vault, amount]))
  log(`deposit ${money(amount)}`, await send(owner, vault, vaultAbi, 'deposit', [amount]))
} else console.log(`  vault already holds ${money(bal)}`)

// agent session (starts after the recall window)
const s = await agentSession(vault)
if (!s.active) log(`grantSession to agent ${agent.address}`, await grantAgentSession(vault))
else console.log(`  agent session already granted`)
const s2 = await agentSession(vault)
const wait = Number(s2.start - (await chainNow()))

console.log(`
drill vault  ${vault}${addrUrl(vault) ? `  ${addrUrl(vault)}` : ''}
owner        ${owner.address}  (the "stolen" key)  gas ${formatEther(await pub.getBalance({ address: owner.address }))}
agent        ${agent.address}  gas ${formatEther(await pub.getBalance({ address: agent.address }))}
relayer      ${relayer.address}${relayer.address === agent.address ? ' (= agent)' : ''}  gas ${formatEther(await pub.getBalance({ address: relayer.address }))}
guardian key #${state.guardianIndex} of the DRILL_GUARDIAN_SEED chain
agent session ${wait > 0 ? `starts in ${wait}s` : 'is live'}
state        ${STATE_FILE}
Optional: the registry owner can registry.setVault(${vault}, true) to give it an instant lane; the drill does not need it.`)
