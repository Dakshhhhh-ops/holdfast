// Public, no-wallet Q-Day drill. Keys stay in this process; the browser only gets hashes and explorer links.
//   POST /drill/run      runs one drill. JSON when done, or NDJSON as it goes with ?stream=1 (or Accept: application/x-ndjson)
//   GET  /drill/status   vault, frozen?, busy?, next-ready time, last run
//   GET  /health
// One drill at a time (409 while busy); per-IP limit DRILL_RATE runs per DRILL_RATE_WINDOW_SEC (default 3 per 600 s).
import { createServer } from 'node:http'
import { CHAIN_ID, EXPLORER, D, tokenAbi, pub, owner, agent, relayer, readVault, money, addrUrl, errName, CFG, vaultAbi } from './lib.mjs'
import { runDrill, drillState, readiness } from './drill.mjs'

const env = process.env
const PORT = Number(env.PORT || 8790)
const RATE = Number(env.DRILL_RATE || 3), WINDOW_MS = Number(env.DRILL_RATE_WINDOW_SEC || 600) * 1000
const TRUST_PROXY = env.TRUST_PROXY === '1' // behind a host's proxy (Render, Fly, Railway...) the client IP is in X-Forwarded-For
const ORIGIN = env.CORS_ORIGIN || '*'

const hits = new Map() // ip -> timestamps of accepted runs. shortcut: in memory, resets on restart
function rateCheck(ip) {
  const now = Date.now(), t = (hits.get(ip) || []).filter(x => now - x < WINDOW_MS)
  hits.set(ip, t)
  return t.length >= RATE ? Math.ceil((t[0] + WINDOW_MS - now) / 1000) : 0
}
const clientIp = req => (TRUST_PROXY && String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()) || req.socket.remoteAddress

let busy = null // { runId?, startedAt, steps: [] } while a drill runs
let last = null

// Warn early if app/src/abi doesn't match the deployed vault (the other side of the ABI-at-runtime choice).
async function abiCheck(vault) {
  const { toFunctionSelector } = await import('viem')
  const code = ((await pub.getCode({ address: vault })) || '').toLowerCase()
  const want = ['executeSession', 'grantSession', 'guardianCancelAll', 'unfreeze', 'updateSettings', 'execute']
  const missing = want.filter(n => !code.includes(toFunctionSelector(vaultAbi.find(f => f.type === 'function' && f.name === n)).slice(2)))
  return missing.length ? `ABI does not match the deployed vault for: ${missing.join(', ')} (refresh app/src/abi or set ABI_DIR)` : null
}

async function status() {
  const state = drillState(), vault = state.vault
  const [r, balance, guardianNonce] = await Promise.all([
    readiness(state),
    pub.readContract({ address: D.tUSD8, abi: tokenAbi, functionName: 'balanceOf', args: [vault] }),
    readVault(vault, 'guardianNonce'),
  ])
  return {
    chainId: CHAIN_ID, explorer: EXPLORER || null, vault, vaultUrl: addrUrl(vault), balance: money(balance),
    owner: owner.address, agent: agent.address, relayer: relayer.address,
    frozen: r.frozen, busy: !!busy, current: busy, agentSessionActive: r.sessionActive,
    readyInSeconds: busy ? null : r.readyIn ?? Number(CFG.recallWindow), // a run started now waits this long first
    recallWindowSeconds: Number(CFG.recallWindow), guardianKeyIndex: state.guardianIndex, guardianNonce: Number(guardianNonce),
    runs: state.runs || 0, lastRun: last || state.lastRun || null, abiWarning: await abiCheck(vault),
    rateLimit: { runs: RATE, perSeconds: WINDOW_MS / 1000 },
  }
}

const headers = { 'access-control-allow-origin': ORIGIN, 'access-control-allow-headers': 'content-type, accept', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'cache-control': 'no-store' }

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x')
  const json = (code, body) => { res.writeHead(code, { ...headers, 'content-type': 'application/json' }); res.end(JSON.stringify(body, null, 1)) }
  try {
    if (req.method === 'OPTIONS') return res.writeHead(204, headers).end()
    if (req.method === 'GET' && url.pathname === '/health') return json(200, { ok: true, chainId: CHAIN_ID })
    if (req.method === 'GET' && url.pathname === '/drill/status') return json(200, await status())
    if (req.method !== 'POST' || url.pathname !== '/drill/run') return json(404, { error: 'not found' })

    if (busy) return json(409, { error: 'A drill is running right now. Watch it on /drill/status and try again in a minute.', current: busy })
    const ip = clientIp(req), wait = rateCheck(ip)
    if (wait) return json(429, { error: `Limit is ${RATE} drills per ${WINDOW_MS / 60000} minutes. Try again in ${wait}s.`, retryAfterSeconds: wait })
    hits.get(ip).push(Date.now())
    busy = { startedAt: new Date().toISOString(), steps: [] }

    const stream = url.searchParams.get('stream') === '1' || /ndjson/.test(req.headers.accept || '')
    if (stream) res.writeHead(200, { ...headers, 'content-type': 'application/x-ndjson' })
    const emit = ev => {
      if (ev.type === 'step') busy.steps.push(ev.step)
      if (ev.type === 'start') busy.runId = ev.runId
      if (ev.type === 'wait') busy.waitingSeconds = ev.seconds
      if (stream) res.write(JSON.stringify(ev) + '\n')
    }
    try {
      const run = await runDrill(emit)
      last = { runId: run.runId, ok: run.ok, at: run.at, steps: run.steps }
      console.log(`drill ${run.runId} ${run.ok ? 'ok' : 'FAILED'} from ${ip}`)
      if (stream) res.end(JSON.stringify({ type: 'done', run }) + '\n')
      else json(run.ok ? 200 : 500, run)
    } catch (e) {
      console.error('drill error:', e)
      const body = { error: errName(e), steps: busy.steps }
      if (stream) res.end(JSON.stringify({ type: 'error', ...body }) + '\n')
      else json(500, body)
    } finally { busy = null }
  } catch (e) {
    if (!res.headersSent) json(500, { error: errName(e) })
    else res.end()
  }
}).listen(PORT, () => {
  console.log(`drill on :${PORT}, chain ${CHAIN_ID}, owner ${owner.address}, agent ${agent.address}, relayer ${relayer.address}`)
  try { console.log(`vault ${drillState().vault}`) } catch (e) { console.warn(e.message) }
})
