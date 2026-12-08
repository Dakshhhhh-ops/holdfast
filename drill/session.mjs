// The only place that knows the shape of the agent-session calls. Field lists come from the ABI (app/src/abi),
// so a new field there either gets filled below or fails loudly naming itself.
//   grantSession(key, budget, expiry, [payees], nonce, deadline, sig)       owner-signed EIP-712 GrantSession
//   executeSession(SessionPay{to, amount, nonce, deadline, [invoiceHash]}, sig)   signed by the session key
import { keccak256, toHex, isAddress } from 'viem'
import {
  D, CFG, pub, vaultAbi, owner, agent, relayer, typedFields, fill, fnAbi, domain, freshNonce, deadline, send, chainNow,
} from './lib.mjs'

// Payees the agent may pay instantly (only used if the vault's GrantSession has a payee list).
const allowedPayees = () => (D.payees || []).map(p => p.address).filter(a => isAddress(a || '')).slice(0, 16)

/// Owner grants the agent key a session (relayer submits). It starts after the vault's recallWindow.
export async function grantAgentSession(vault) {
  const fields = typedFields(vaultAbi, 'grantSession', { drop: ['sig'] })
  const now = await chainNow()
  const message = fill(fields, {
    key: agent.address, budget: CFG.sessionBudget, expiry: now + CFG.sessionDays * 86400n,
    payees: allowedPayees(), nonce: freshNonce(), deadline: deadline(),
  }, 'GrantSession')
  const sig = await owner.signTypedData({ domain: domain(vault), types: { GrantSession: fields }, primaryType: 'GrantSession', message })
  const args = fnAbi(vaultAbi, 'grantSession').inputs.map(i => (i.name === 'sig' ? sig : message[i.name]))
  return send(relayer, vault, vaultAbi, 'grantSession', args)
}

/// The agent pays what an invoice asked for, signing with its session key and sending the tx itself.
export async function agentPayInvoice(vault, { to, amount, invoiceText }) {
  const fields = typedFields(vaultAbi, 'executeSession', { tuple: 0 })
  const p = fill(fields, { to, amount, nonce: freshNonce(), deadline: deadline(), invoiceHash: keccak256(toHex(invoiceText)) }, 'SessionPay')
  const sig = await agent.signTypedData({ domain: domain(vault), types: { SessionPay: fields }, primaryType: 'SessionPay', message: p })
  return send(agent, vault, vaultAbi, 'executeSession', [p, sig])
}

/// { active, start } for the agent key (sessions() returns budget, spent, expiry, epoch, active, start).
export async function agentSession(vault) {
  const s = await pub.readContract({ address: vault, abi: vaultAbi, functionName: 'sessions', args: [agent.address] })
  return { active: s[4], start: s[5], budget: s[0], spent: s[1] }
}
