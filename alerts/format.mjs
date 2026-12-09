// Alert wording, kept free of network and env so the tests can check it directly.
// The first line is what a phone notification shows: who, how much, when it leaves.
import { formatUnits } from 'viem'

export const money = v => `${Number(formatUnits(v, 6)).toLocaleString('en-US', { maximumFractionDigits: 6 })} tUSD8`
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
export const span = s => s < 3600 ? plural(Math.max(1, Math.round(s / 60)), 'minute') : s < 172800 ? plural(Math.round(s / 3600), 'hour') : plural(Math.round(s / 86400), 'day')
export const short = a => `${a.slice(0, 6)}…${a.slice(-4)}`
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// "14:32 UTC on 9 Dec (5 minutes left)"
export function when(t, now) {
  const d = new Date(Number(t) * 1000), s = Number(t) - now / 1000, hm = d.toISOString().slice(11, 16)
  return `${hm} UTC on ${d.getUTCDate()} ${MON[d.getUTCMonth()]} (${s >= 0 ? `${span(s)} left` : `${span(-s)} ago`})`
}

const BATCH = ['Held', 'AgentHeld']
// One group per message, in order of each group's first log. Every Held in the page goes into one message,
// and every AgentHeld into another, so a drain of 20 payments is one alert, not 20.
export function plan(logs) {
  const groups = [], open = {}
  for (const l of logs) {
    if (BATCH.includes(l.eventName) && open[l.eventName]) { open[l.eventName].push(l); continue }
    const g = [l]
    groups.push(g)
    if (BATCH.includes(l.eventName)) open[l.eventName] = g
  }
  return groups
}

// payeeOf(addr) -> { name } ('' when not on the trusted payee list). ctx: { payeeOf, appUrl, explorer, now }
export async function message(group, { payeeOf, appUrl, explorer, now = Date.now() }) {
  const a = group[0].args, n = group.length, name = group[0].eventName
  const total = group.reduce((s, l) => s + (l.args.amount ?? 0n), 0n)
  const payees = [...new Set(group.map(l => l.args.to).filter(Boolean))]
  const known = Object.fromEntries(await Promise.all(payees.map(async p => [p, (await payeeOf(p)).name])))
  const who = p => known[p] ? `${known[p]} (${p})` : `${p}, NOT on the trusted payee list`
  const head1 = p => known[p] || `unverified ${short(p)}`
  const toLine = payees.length === 1 ? `To: ${who(payees[0])}` : `To ${payees.length} accounts:\n${payees.slice(0, 5).map(p => `- ${who(p)}`).join('\n')}${payees.length > 5 ? `\n- and ${payees.length - 5} more` : ''}`
  const toHead = payees.length === 1 ? head1(payees[0]) : `${payees.length} accounts`
  const why = {
    unverified: 'Why held: the account is not on the trusted payee list.',
    over: "Why held: the amount is more than the payee's bond or the instant limit covers.",
  }
  let lines
  if (name === 'Held') {
    const first = group.map(l => l.args.releaseAt).reduce((x, y) => y < x ? y : x)
    const reasons = [...new Set(payees.map(p => known[p] ? why.over : why.unverified))]
    lines = [n === 1
      ? `Holdfast: ${money(total)} to ${toHead} leaves at ${when(first, now)}`
      : `Holdfast: ${n} payments to ${toHead} waiting, ${money(total)} total, first leaves at ${when(first, now)}`,
      toLine, ...reasons,
      `${n === 1 ? 'It is' : 'They are'} sent automatically at that time unless the guardian cancels.`]
  } else if (name === 'AgentHeld') {
    lines = [n === 1
      ? `Holdfast: the bill-pay assistant wants to pay ${money(total)} to ${toHead}, waiting for approval`
      : `Holdfast: the bill-pay assistant wants to make ${n} payments to ${toHead}, ${money(total)} total, waiting for approval`,
      toLine, `Why held: assistant payments to this payee need the owner's approval.`,
      'Nothing leaves unless the owner approves. If the owner approves and you did not expect it, cancel before it leaves.']
  } else if (name === 'SessionGranted') {
    lines = [`Holdfast: a new bill-pay assistant session may spend up to ${money(a.budget)}, until ${when(a.expiry, now)}`,
      `Assistant key: ${a.key}`, 'Why you are told: a new session can spend money. If the owner did not do this, the owner key may be stolen.']
  } else if (name === 'SettingsQueued') {
    lines = [`Holdfast: the safety settings change at ${when(a.eta, now)}`,
      `New settings: pay at once up to ${money(a.instantCap)}, hold other payments for ${span(Number(a.recallWindow))}. Recovery address: ${a.recoveryAddress}`,
      'Why held: changes that loosen the settings wait, so the guardian can cancel them.']
  } else if (name === 'RecoveryQueued') {
    lines = [`Holdfast: the account moves to a new owner at ${when(a.eta, now)}`,
      `New owner: ${a.newOwner}`, 'Why held: a change of owner waits, so the guardian can cancel it.']
  } else if (name === 'GuardianCancelAll') {
    lines = ['Holdfast: the guardian cancelled all held payments and locked the account', 'Nothing more can be paid until the owner and guardian unlock it.']
  } else throw new Error(`no wording for ${name}`)
  if (appUrl && name !== 'GuardianCancelAll') lines.push(`Not expected? Cancel on the Guardian screen: ${appUrl}#guardian`)
  if (explorer) lines.push(`Details: ${explorer}/tx/${group[0].transactionHash}`)
  return lines.join('\n')
}
