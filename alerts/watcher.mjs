// Out-of-app alerts: polls the vault for the events a guardian must see and sends each one to Telegram, once.
// Run: npm start (reads the root .env). Does nothing unless TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set.
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createPublicClient, http, formatUnits } from 'viem'

try { process.loadEnvFile(new URL('../.env', import.meta.url)) } catch {} // real env vars win
const env = process.env, TOKEN = env.TELEGRAM_BOT_TOKEN, CHAT = env.TELEGRAM_CHAT_ID
if (!TOKEN || !CHAT) {
  console.log('alerts off: set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID in .env to turn them on (docs/setup.md)')
  process.exit(0)
}

const json = p => JSON.parse(readFileSync(new URL(p, import.meta.url)))
let dep = {}
try { dep = json('../app/src/deployments.json') } catch {}
const VAULT = env.VAULT || dep.vault, RPC = env.RPC_URL || dep.rpc || 'https://rpc-test.qday.info'
const EXPLORER = (env.EXPLORER_URL || dep.explorer || 'https://explorer-test.qday.info').replace(/\/$/, '')
const GUARDIAN = `${env.APP_URL || 'http://localhost:5173/'}#guardian`
const POLL = Number(env.POLL_MS || 5000), API = env.TELEGRAM_API || 'https://api.telegram.org'
const STATE = env.STATE_FILE || fileURLToPath(new URL('state.json', import.meta.url))
if (!VAULT) { console.error('no vault: set VAULT in .env or deploy first (app/src/deployments.json)'); process.exit(1) }

const vaultAbi = json('../app/src/abi/HoldfastVault.json'), regAbi = json('../app/src/abi/PayeeBondRegistry.json')
const WATCH = ['Held', 'AgentHeld', 'SessionGranted', 'SettingsQueued', 'RecoveryQueued', 'GuardianCancelAll']
const events = vaultAbi.filter(x => x.type === 'event' && WATCH.includes(x.name))
const client = createPublicClient({ transport: http(RPC, { retryCount: 0, timeout: 10_000 }) }) // the loop below retries

const money = v => `${formatUnits(v, 6)} tUSD8`
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const span = s => s < 3600 ? plural(Math.max(1, Math.round(s / 60)), 'minute') : s < 172800 ? plural(Math.round(s / 3600), 'hour') : plural(Math.round(s / 86400), 'day')
const when = t => {
  const s = Number(t) - Date.now() / 1000
  return `${new Date(Number(t) * 1000).toUTCString().replace('GMT', 'UTC')} (${s >= 0 ? `in ${span(s)}` : `${span(-s)} ago`})`
}
let registry
async function payee(to) {
  registry ??= await client.readContract({ address: VAULT, abi: vaultAbi, functionName: 'registry' })
  const { name } = await client.readContract({ address: registry, abi: regAbi, functionName: 'payeeOf', args: [to] })
  return name ? `${name} (${to})` : `${to}. This account is NOT on the trusted payee list`
}

const say = {
  Held: async a => `A payment of ${money(a.amount)} is on hold.\nTo: ${await payee(a.to)}.\nIt will be sent on ${when(a.releaseAt)} unless someone cancels it.`,
  AgentHeld: async a => `The bill-pay assistant tried to pay ${money(a.amount)}.\nTo: ${await payee(a.to)}.\nIt is on hold. Nothing is sent unless the owner approves it.`,
  SessionGranted: a => `The bill-pay assistant was allowed to spend up to ${money(a.budget)}, until ${when(a.expiry)}.`,
  SettingsQueued: a => `Someone asked to change the safety settings: pay at once up to ${money(a.instantCap)}, hold other payments for ${span(Number(a.recallWindow))}.\nThe change starts on ${when(a.eta)}.`,
  RecoveryQueued: a => `Someone asked to move this account to a new owner (${a.newOwner}).\nThis happens on ${when(a.eta)}.`,
  GuardianCancelAll: () => 'The guardian cancelled all held payments and locked the account. Nothing more can be paid until it is unlocked.',
}
const message = async l => `Holdfast alert\n\n${await say[l.eventName](l.args)}\n\nNot expected? Open the Guardian screen now:\n${GUARDIAN}\n\nDetails: ${EXPLORER}/tx/${l.transactionHash}`

async function send(text) {
  const r = await fetch(`${API}/bot${TOKEN}/sendMessage`, { method: 'POST', signal: AbortSignal.timeout(10_000),
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: CHAT, text, disable_web_page_preview: true }) })
  const j = await r.json().catch(() => ({}))
  if (!j.ok) throw new Error(`Telegram refused the message: ${r.status} ${j.description ?? ''}`)
}

// State = the next log to handle, {block, log}. Saved after each sent alert, so a restart never repeats one.
const save = c => { writeFileSync(STATE + '.tmp', JSON.stringify(c)); renameSync(STATE + '.tmp', STATE) } // rename: a kill mid-write can't corrupt it
let cur
try { cur = JSON.parse(readFileSync(STATE)) } catch {}
const sleep = ms => new Promise(r => setTimeout(r, ms))
console.log(`watching vault ${VAULT}, alerts to Telegram chat ${CHAT}`)

for (let wait = POLL; ; await sleep(wait)) {
  try {
    const head = Number(await client.getBlockNumber())
    if (!cur) save(cur = { block: head + 1, log: 0 }) // first run: from now on, no history
    const to = Math.min(head, cur.block + 999) // shortcut: 1000-block pages, may need fewer on RPCs with tighter getLogs limits
    if (to >= cur.block) {
      const logs = await client.getLogs({ address: VAULT, events, fromBlock: BigInt(cur.block), toBlock: BigInt(to) })
      for (const l of logs) {
        if (Number(l.blockNumber) === cur.block && l.logIndex < cur.log) continue
        await send(await message(l))
        console.log(`sent ${l.eventName} ${l.transactionHash}`)
        save(cur = { block: Number(l.blockNumber), log: l.logIndex + 1 })
      }
      save(cur = { block: to + 1, log: 0 })
    }
    wait = to < head ? 0 : POLL // catching up: next page at once
  } catch (e) {
    wait = Math.min(Math.max(wait, POLL) * 2, 60_000)
    console.error(`alert watcher: ${String(e?.shortMessage || e?.message || e).replaceAll(TOKEN, '<token>')}; retrying in ${wait / 1000} s`)
  }
}
