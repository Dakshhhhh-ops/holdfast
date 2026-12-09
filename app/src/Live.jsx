import { useEffect, useRef, useState } from 'react'
import { short, chain } from './lib'

// Public Q-Day drill service (drill/server.mjs). Unset: the page explains and links to the recorded local run.
const DRILL = (import.meta.env.VITE_DRILL_URL || '').replace(/\/$/, '')
const PROOF = 'https://github.com/Dakshhhhh-ops/holdfast/blob/main/app/screens/e2e-results.json'
const WAKE = 'Waking the demo server. It sleeps when nobody uses it and takes 30 to 60 seconds to start.'

const STEPS = [
  [1, 'A thief with the stolen owner key pays a stranger', 'Held: it waits out the recall window'],
  [2, 'The bill-pay agent pays a prompt-injected invoice', 'AgentHeld: it waits for the owner'],
  [3, 'The thief loosens the vault settings', 'SettingsQueued: not applied yet'],
  [4, 'The guardian cancels everything with one Lamport signature', 'GuardianCancelAll: vault frozen'],
  [5, 'The thief tries to unfreeze alone', 'Reverted on chain: still frozen'],
  [6, 'Reset for the next visitor', 'Unfrozen, agent session re-armed'],
]

// What a row shows: done / reverted as expected / failed from the server's step objects, else pending or sending.
function rowState(n, got, running, next) {
  if (got.length) {
    if (got.some(s => !s.ok)) return ['failed', 'Failed']
    return got[0].status === 'reverted' ? ['reverted', 'Reverted, as expected'] : ['done', 'Done']
  }
  return running && n === next ? ['sending', 'Sending…'] : ['pending', 'Pending']
}

// fetch that says "waking" if the server is slow to answer (free host asleep)
async function call(path, opts, onSlow) {
  const t = setTimeout(onSlow, 3000)
  try { return await fetch(DRILL + path, opts) } finally { clearTimeout(t) }
}

export default function Live() {
  const [steps, setSteps] = useState([]) // server step objects, in order
  const [phase, setPhase] = useState('idle') // idle | connecting | waiting | running | watching | done | error
  const [note, setNote] = useState('') // spoken (aria-live)
  const [last, setLast] = useState(null) // /drill/status
  const [until, setUntil] = useState(0) // wait countdown end (ms)
  const [now, setNow] = useState(Date.now())
  const [summary, setSummary] = useState('')
  const lock = useRef(false), sumRef = useRef(null), startBal = useRef(null), poll = useRef(null)

  useEffect(() => { if (until) { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) } }, [until])
  useEffect(() => { if (DRILL) loadStatus(true); return () => clearInterval(poll.current) }, [])

  async function loadStatus(first) {
    try {
      const r = await call('/drill/status', {}, () => first && setNote(WAKE))
      const s = await r.json()
      if (!r.ok) throw new Error(s.error || `HTTP ${r.status}`)
      setLast(s)
      if (first) setNote('')
      if (s.busy) watch(s)
      return s
    } catch (e) {
      if (first) setNote(`Could not reach the demo server (${e.message}). Try again in a minute.`)
    }
  }

  // Someone else's run is going: show its steps from /drill/status until it ends.
  function watch(s) {
    if (lock.current) return
    lock.current = true
    setPhase('watching'); setSummary(''); setSteps(s.current?.steps || [])
    setNote('Someone else is running the drill right now. Their steps appear below as they happen.')
    poll.current = setInterval(async () => {
      const s2 = await fetch(DRILL + '/drill/status').then(r => r.json()).catch(() => null)
      if (!s2) return
      setLast(s2)
      if (s2.busy) return setSteps(s2.current?.steps || [])
      clearInterval(poll.current); lock.current = false
      setSteps(s2.lastRun?.steps || []); setPhase('idle')
      setNote('Their run has finished. You can run the attack now.')
    }, 3000)
  }

  function on(ev) {
    if (ev.type === 'wait') {
      setPhase('waiting'); setUntil(Date.now() + ev.seconds * 1000); setNow(Date.now())
      setNote(`Waiting ${ev.seconds} seconds first. ${ev.why}`)
    } else if (ev.type === 'start') {
      startBal.current = ev.balance
      setPhase('running'); setUntil(0); setNote(`Started. The vault holds ${ev.balance}.`)
    } else if (ev.type === 'step') {
      const s = ev.step
      setSteps(a => [...a, s])
      setNote(`${s.n ? `Step ${s.n}` : 'Preflight'}: ${s.outcome}`)
    } else if (ev.type === 'done') {
      setSteps(ev.run.steps); setPhase('done')
    } else if (ev.type === 'error') {
      setSteps(ev.steps || []); setPhase('error'); setUntil(0)
      setNote(`The drill stopped: ${ev.error}`)
    }
    return ev
  }

  async function run() {
    if (lock.current) return // double click
    lock.current = true
    setSteps([]); setSummary(''); setUntil(0); setPhase('connecting'); setNote('Connecting to the demo server…')
    let end = null // the stream's last event: done or error
    try {
      const r = await call('/drill/run?stream=1', { method: 'POST', headers: { accept: 'application/x-ndjson' } }, () => setNote(WAKE))
      if (!r.ok) {
        const b = await r.json().catch(() => ({}))
        lock.current = false
        if (r.status === 409 && b.current) return watch({ current: b.current })
        setPhase('error'); setNote(b.error || `The demo server answered ${r.status}.`)
        return
      }
      setPhase('running'); setNote('Connected. Checking the vault…')
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
      let buf = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (value) buf += value
        let i
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1)
          if (line) end = on(JSON.parse(line))
        }
        if (done) break
      }
      if (buf.trim()) end = on(JSON.parse(buf))
      if (end?.type !== 'done' && end?.type !== 'error') { setPhase('error'); setUntil(0); setNote('The connection dropped before the end. The last run is shown below once it finishes.') }
    } catch (e) {
      setPhase('error'); setNote(`Could not reach the demo server (${e.message}). Try again in a minute.`)
    }
    lock.current = false
    const s = await loadStatus()
    const run = end?.type === 'done' && end.run
    if (run) {
      const held = run.steps.filter(x => x.n >= 1 && x.n <= 3 && x.ok).length
      const kept = s && startBal.current === s.balance
      const text = `${run.ok ? 'Attack stopped.' : 'Some steps did not go as planned.'} ${kept ? `0 tUSD8 left the vault (${s.balance} before and after). ` : ''}1 guardian signature cancelled ${held} pending item${held === 1 ? '' : 's'}.`
      setSummary(text); setNote(text)
      setTimeout(() => sumRef.current?.focus())
    }
  }

  const byN = n => steps.filter(s => s.n === n)
  const done = steps.filter(s => s.n > 0).map(s => s.n)
  const next = done.length ? Math.max(...done) + 1 : 1
  const busy = ['connecting', 'waiting', 'running', 'watching'].includes(phase)
  const pre = steps.filter(s => s.n === 0)
  const lr = last?.lastRun

  return (
    <section aria-labelledby="h-live">
      <h1 id="h-live">Live demo</h1>
      <p className="lede">No wallet, no funds: a real attack on a demo vault on {chain.name}, stopped by one guardian signature.</p>
      {!DRILL ? (
        <p className="notice">The live demo goes up once the testnet deploy is done. Until then, see the <a href={PROOF} target="_blank" rel="noreferrer">recorded local run</a> with every transaction hash.</p>
      ) : <>
        <button className="primary" onClick={run} disabled={busy} aria-describedby="live-note">
          {phase === 'connecting' || phase === 'waiting' || phase === 'running' ? 'Attack running…' : phase === 'watching' ? 'Another run is going…' : 'Run the attack'}
        </button>
        <p id="live-note" className="status" role="status" aria-live="polite">{note}</p>
        {phase === 'waiting' && until > now && <p className="card wait">Starts in <strong>{Math.ceil((until - now) / 1000)} s</strong>. The agent's new session is in its safety wait.</p>}
        {lr && phase === 'idle' && !steps.length && (
          <p className="muted">Last run {lr.ok ? 'passed' : 'failed'} at {new Date(lr.at).toLocaleString()}{last.vaultUrl ? <>, on <a href={last.vaultUrl} target="_blank" rel="noreferrer">this vault</a></> : ''}. Vault balance now {last.balance}.</p>
        )}
      </>}
      {pre.map((s, i) => <p key={i} className="muted">Preflight: {s.outcome} <Tx s={s} /></p>)}
      <ol className="plainlist live-steps">
        {STEPS.map(([n, title, expect]) => {
          const got = byN(n), [st, label] = rowState(n, got, phase === 'running' || phase === 'watching', next)
          return (
            <li key={n} className={`card live-step ${st}`}>
              <p className="beat-n">Step {n} · <span className={`badge ${st}`}>{label}</span></p>
              <h2>{title}</h2>
              <p className="muted">Expected: {expect}</p>
              {got.map((s, i) => (
                <p key={i}>
                  {s.event || (s.status === 'reverted' ? `reverted${s.revertReason ? ` (${s.revertReason})` : ''}` : s.status)} <Tx s={s} />
                  <br /><span className="muted">{s.outcome}</span>
                </p>
              ))}
            </li>
          )
        })}
      </ol>
      {summary && <p ref={sumRef} tabIndex={-1} className="card ok"><strong>{summary}</strong></p>}
      {lr && !lr.steps && phase === 'idle' && <p className="muted">The last run's transactions: {lr.txs?.map(h => last.explorer
        ? <a key={h} className="mono" href={`${last.explorer.replace(/\/$/, '')}/tx/${h}`} target="_blank" rel="noreferrer">{short(h)} </a>
        : <span key={h} className="mono">{short(h)} </span>)}</p>}
    </section>
  )
}

function Tx({ s }) {
  if (!s.txHash) return <span>(no transaction)</span>
  return s.explorerUrl
    ? <a className="mono" href={s.explorerUrl} target="_blank" rel="noreferrer" aria-label={`Transaction ${short(s.txHash)} on the explorer`}>{short(s.txHash)}</a>
    : <span className="mono" title={s.txHash}>{short(s.txHash)}</span>
}
