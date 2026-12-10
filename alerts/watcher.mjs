// Out-of-app alerts: polls the vault for the events a guardian must see and sends them to Telegram, once.
// Payments held in the same poll are batched into one message; sends are spaced GAP ms apart.
// Run: npm start (reads the root .env). Does nothing unless TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set.
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createPublicClient, http } from 'viem'
import { plan, message } from './format.mjs'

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
const APP_URL = env.APP_URL || '' // no link when unset
const POLL = Number(env.POLL_MS || 5000), API = env.TELEGRAM_API || 'https://api.telegram.org'
const GAP = 3000 // Telegram allows about 20 messages a minute in a group chat
const STATE = env.STATE_FILE || fileURLToPath(new URL('state.json', import.meta.url))
if (!VAULT) { console.error('no vault: set VAULT in .env or deploy first (app/src/deployments.json)'); process.exit(1) }

const vaultAbi = json('../app/src/abi/HoldfastVault.json'), regAbi = json('../app/src/abi/PayeeBondRegistry.json')
const WATCH = ['Held', 'AgentHeld', 'SessionGranted', 'SettingsQueued', 'RecoveryQueued', 'GuardianCancelAll']
const events = vaultAbi.filter(x => x.type === 'event' && WATCH.includes(x.name))
const client = createPublicClient({ transport: http(RPC, { retryCount: 0, timeout: 10_000 }) }) // the loop below retries

let registry
async function payeeOf(to) {
  registry ??= await client.readContract({ address: VAULT, abi: vaultAbi, functionName: 'registry' })
  return client.readContract({ address: registry, abi: regAbi, functionName: 'payeeOf', args: [to] })
}

let last = 0
async function send(text) {
  await sleep(last + GAP - Date.now())
  last = Date.now()
  const r = await fetch(`${API}/bot${TOKEN}/sendMessage`, { method: 'POST', signal: AbortSignal.timeout(10_000),
    headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: CHAT, text, disable_web_page_preview: true }) })
  const j = await r.json().catch(() => ({}))
  if (!j.ok) throw Object.assign(new Error(`Telegram refused the message: ${r.status} ${j.description ?? ''}`), { retryAfter: j.parameters?.retry_after })
}

// State = the next log to handle, {block, log}. Saved after each sent alert, so a restart never drops one.
const save = c => { writeFileSync(STATE + '.tmp', JSON.stringify(c)); renameSync(STATE + '.tmp', STATE) } // rename: a kill mid-write can't corrupt it
let cur
try { cur = JSON.parse(readFileSync(STATE)) } catch {}
const sleep = ms => new Promise(r => setTimeout(r, ms))
let announced = false

for (let wait = POLL; ; await sleep(wait)) {
  try {
    const head = Number(await client.getBlockNumber())
    if (!cur) save(cur = { block: head + 1, log: 0 }) // first run: from now on, no history
    // only now is "from now on" a real block, so a payment made right after this line is never skipped
    if (!announced) { console.log(`watching vault ${VAULT} from block ${cur.block}, alerts to Telegram chat ${CHAT}`); announced = true }
    const to = Math.min(head, cur.block + 999) // shortcut: 1000-block pages, may need fewer on RPCs with tighter getLogs limits
    if (to >= cur.block) {
      const logs = await client.getLogs({ address: VAULT, events, fromBlock: BigInt(cur.block), toBlock: BigInt(to) })
      const groups = plan(logs.filter(l => Number(l.blockNumber) > cur.block || l.logIndex >= cur.log))
      for (const [i, g] of groups.entries()) {
        await send(await message(g, { payeeOf, appUrl: APP_URL, explorer: EXPLORER }))
        console.log(`sent ${g[0].eventName} x${g.length} ${g[0].transactionHash}`)
        // Resume from the next unsent group's first log. A crash here may resend part of a batch; it never drops one.
        const next = groups[i + 1]?.[0]
        if (next) save(cur = { block: Number(next.blockNumber), log: next.logIndex })
      }
      save(cur = { block: to + 1, log: 0 })
    }
    wait = to < head ? 0 : POLL // catching up: next page at once
  } catch (e) {
    wait = Math.max(Math.min(Math.max(wait, POLL) * 2, 60_000), (e?.retryAfter ?? 0) * 1000)
    console.error(`alert watcher: ${String(e?.shortMessage || e?.message || e).replaceAll(TOKEN, '<token>')}; retrying in ${wait / 1000} s`)
  }
}
