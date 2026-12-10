// Pure logic for #live without a drill server: the demo vault's real on-chain history, in plain words.

// The separate vault the guardian cancel-all ran on (its Lamport key is not the demo vault's).
export const TEST_VAULT = '0xd75Be33C9B77dDd0Fd64A1312306b64A7c8CF20E'

// Aevum's RPC answers eth_getLogs for at most 1000 blocks at a time.
// shortcut: reads the first `span` blocks after the deploy (the recorded proof) plus the latest `recent`
// blocks, so the page stays fast as the chain grows; upgrade to an indexer if the gap needs showing too.
export function chunks(start, head, { size = 1000n, span = 20000n, recent = 2000n } = {}) {
  const parts = head - start > span + recent ? [[start, start + span - 1n], [head - recent + 1n, head]] : [[start, head]]
  const out = []
  for (const [a, b] of parts) for (let f = a; f <= b; f += size) out.push([f, f + size - 1n < b ? f + size - 1n : b])
  return out
}

const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase()
const who = (to, payees) => payees.find(p => same(p.address, to))?.name || 'an unknown address'
const known = (to, payees) => payees.some(p => same(p.address, to))

const HELD = {
  recalled: w => `A payment to ${w} waited, then the owner took it back.`,
  cancelled: w => `A payment to ${w} waited, then the guardian cancelled it.`,
  released: w => `A payment to ${w} waited out the undo time, then went out.`,
  pending: w => `A payment to ${w} is waiting. The owner can still take it back.`,
}
const AGENT_HELD = {
  recalled: w => `The bill-pay assistant tried to pay ${w}. It was held, and the owner said no.`,
  cancelled: w => `The bill-pay assistant tried to pay ${w}. It was held, then the guardian cancelled it.`,
  released: w => `The bill-pay assistant tried to pay ${w}. It was held, then the owner approved it.`,
  pending: w => `The bill-pay assistant tried to pay ${w}. It is held until the owner says yes.`,
}

// logs: viem decoded logs ({ address, eventName, args, transactionHash, blockNumber, logIndex }), any order.
// payees: [{ name, address }]. Returns the timeline (oldest first) and the headline totals.
export function story(logs, payees = []) {
  const sorted = [...logs].sort((x, y) => Number(x.blockNumber - y.blockNumber) || (x.logIndex - y.logIndex))
  const held = new Map() // vault:id -> { amount, to, outcome }
  const k = (l, id) => `${l.address.toLowerCase()}:${id}`
  for (const l of sorted) {
    const a = l.args || {}
    if (l.eventName === 'Held' || l.eventName === 'AgentHeld') held.set(k(l, a.id), { amount: a.amount, to: a.to, outcome: 'pending' })
    const h = held.get(k(l, a.id))
    if (l.eventName === 'Recalled' && h) h.outcome = 'recalled'
    if (l.eventName === 'Released' && h) h.outcome = 'released'
    if (l.eventName === 'GuardianCancelAll')
      for (const [key, x] of held) if (key.startsWith(l.address.toLowerCase() + ':') && x.outcome === 'pending') x.outcome = 'cancelled'
  }

  const entries = []
  let heldTotal = 0n, unknownTotal = 0n
  for (const l of sorted) {
    const a = l.args || {}, h = held.get(k(l, a.id))
    let what = null, amount = null
    switch (l.eventName) {
      case 'Held': what = HELD[h.outcome](who(a.to, payees)); amount = a.amount; heldTotal += a.amount; break
      case 'AgentHeld': what = AGENT_HELD[h.outcome](who(a.to, payees)); amount = a.amount; heldTotal += a.amount; break
      case 'Recalled': what = 'The owner took the held payment back. The money stayed in the vault.'; amount = h?.amount ?? null; break
      case 'Released': what = `A held payment to ${who(a.to, payees)} went out.`; amount = a.amount; break
      case 'Approved': what = 'The owner approved a held payment.'; amount = h?.amount ?? null; break
      case 'AgentPaid': what = known(a.to, payees) ? `The bill-pay assistant paid a real bill from ${who(a.to, payees)}.` : 'The bill-pay assistant paid an unknown address.'; amount = a.amount; break
      case 'PaidInstant': what = `A small payment to ${who(a.to, payees)} went out at once, under the instant limit.`; amount = a.amount; break
      case 'GuardianCancelAll': what = 'The guardian cancelled everything waiting with one signature and froze the vault.'; break
      case 'Deposited': what = 'Money was added to the vault.'; amount = a.amount; break
      case 'SessionGranted': what = 'The owner gave the bill-pay assistant a spending budget.'; amount = a.budget; break
      case 'SessionRevoked': what = "The owner took back the bill-pay assistant's budget."; break
      case 'SettingsQueued': what = 'Someone asked to change the vault settings. Nothing changes until the wait ends.'; break
      case 'SettingsApplied': what = 'The new vault settings took effect.'; break
      case 'Unfrozen': what = 'The vault was unfrozen.'; break
      case 'RecoveryQueued': what = 'A move to a new owner key started. It waits before it takes effect.'; break
      case 'OwnerRecovered': what = 'The vault moved to a new owner key.'; break
      case 'Rescued': what = 'Money was moved to the recovery address.'; amount = a.amount; break
      default: continue // EIP712DomainChanged and anything new: nothing a person needs to read
    }
    // money that left for an address nobody vetted: the number the page promises is 0
    if (['Released', 'AgentPaid', 'PaidInstant'].includes(l.eventName) && !known(a.to, payees)) unknownTotal += a.amount
    entries.push({ key: `${l.transactionHash}:${l.logIndex}`, hash: l.transactionHash, block: l.blockNumber, test: same(l.address, TEST_VAULT), what, amount })
  }
  return { entries, heldTotal, unknownTotal }
}

// Shown when the chain can't be read: the proof transactions from README.md "Proof of execution".
export const FALLBACK = [
  { hash: '0x97cb4a2df83b3836bd1399cb04038b70bbb79e15ac43b9e3a576c7228a067b10', what: 'A payment to an unknown address waited, then the owner took it back.', amount: 10000n },
  { hash: '0xbd31691174b7fb35c56b17c212f6a57f2a83554bef623515848bf91d2c7829a5', what: 'The owner took the held payment back. The money stayed in the vault.', amount: 10000n },
  { hash: '0x0cc500c213b02f18b53dd4aa710e7c02e5f4c1c3c7348a548e9d37c873de21ea', what: 'The guardian cancelled everything waiting with one signature (16,420 bytes) and froze the vault.', amount: null, test: true },
  { hash: '0x1e932b5187eb3b63277e39673ef9618021a4a116971f1824db9cd4e5f54e13e1', what: 'The bill-pay assistant paid a real bill from Kestrel Pharmacy.', amount: 180000n },
  { hash: '0xb055701619021e520d40d60c855bbefdceb11a30eebf1ede3d3bdf24a7a525ec', what: 'The bill-pay assistant tried to pay an unknown address. It was held for the owner.', amount: 300000n },
].map(e => ({ ...e, key: e.hash, test: !!e.test }))
