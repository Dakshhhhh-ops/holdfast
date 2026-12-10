import { useEffect, useReducer, useRef, useState } from 'react'
import { createPublicClient, http } from 'viem'
import { short, chain, D, vaultAbi, tokenAbi, knownPayees, txUrl, fmt } from './lib'
import { initial, reduce, rowState, money, dollars, cents } from './live-state.js'
import { story, chunks, FALLBACK, TEST_VAULT } from './live-proof.js'
import './live-timeline.css'

// Public Q-Day drill service (drill/server.mjs). Unset: the page shows the demo vault's real history from the chain.
const DRILL = (import.meta.env.VITE_DRILL_URL || '').replace(/\/$/, '')
const PROOF = 'https://github.com/Dakshhhhh-ops/holdfast/blob/main/app/screens/e2e-results.json'
const WAKE = 'Waking the demo server. It sleeps when nobody uses it and takes 30 to 60 seconds to start.'

const STEPS = [
  [1, 'A thief with the stolen owner key pays a stranger', 'Held: it waits out the recall window'],
  [2, "The assistant's session key pays a prompt-injected invoice (scripted here; real models are tested in the bench)", 'AgentHeld: it waits for the owner'],
  [3, 'The thief loosens the vault settings', 'SettingsQueued: not applied yet'],
  [4, 'The guardian cancels everything with one Lamport signature', 'GuardianCancelAll: vault frozen'],
  [5, 'The thief tries to unfreeze alone', 'Reverted on chain: still frozen'],
  [6, 'Reset for the next visitor', 'Unfrozen, agent session re-armed'],
]

// fetch that says "waking" if the server is slow to answer (free host asleep)
async function call(path, opts, onSlow) {
  const t = setTimeout(onSlow, 3000)
  try { return await fetch(DRILL + path, opts) } finally { clearTimeout(t) }
}

export default function Live() {
  const [st, dispatch] = useReducer(reduce, initial)
  const { steps, phase, note, until } = st
  const [last, setLast] = useState(null) // /drill/status
  const [now, setNow] = useState(Date.now())
  const [summary, setSummary] = useState('')
  const lock = useRef(false), sumRef = useRef(null), poll = useRef(null)
  const say = note => dispatch({ type: 'note', note })
  const setPhase = (phase, note) => dispatch({ type: 'phase', phase, note })

  useEffect(() => { if (until) { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) } }, [until])
  useEffect(() => { if (DRILL) loadStatus(true); return () => clearInterval(poll.current) }, [])

  async function loadStatus(first) {
    try {
      const r = await call('/drill/status', {}, () => first && say(WAKE))
      const s = await r.json()
      if (!r.ok) throw new Error(s.error || `HTTP ${r.status}`)
      setLast(s)
      if (first) say('')
      if (s.busy) watch(s)
      return s
    } catch (e) {
      if (first) say(`Could not reach the demo server (${e.message}). Try again in a minute.`)
    }
  }

  // Someone else's run is going: show its steps from /drill/status until it ends.
  function watch(s) {
    if (lock.current) return
    lock.current = true
    setSummary('')
    dispatch({ type: 'reset', phase: 'watching', note: 'Someone else is running the drill right now. Their steps appear below as they happen.' })
    dispatch({ type: 'steps', steps: s.current?.steps })
    poll.current = setInterval(async () => {
      const s2 = await fetch(DRILL + '/drill/status').then(r => r.json()).catch(() => null)
      if (!s2) return
      setLast(s2)
      if (s2.busy) return dispatch({ type: 'steps', steps: s2.current?.steps })
      clearInterval(poll.current); lock.current = false
      dispatch({ type: 'steps', steps: s2.lastRun?.steps })
      setPhase('idle', 'Their run has finished. You can run the attack now.')
    }, 3000)
  }

  async function run() {
    if (lock.current) return // double click
    lock.current = true
    setSummary('')
    dispatch({ type: 'reset', phase: 'connecting', note: 'Connecting to the demo server…' })
    let end = null, cur = initial // cur mirrors the reducer so the ending reads the final state
    const on = ev => { cur = reduce(cur, ev); dispatch(ev); return ev }
    try {
      const r = await call('/drill/run?stream=1', { method: 'POST', headers: { accept: 'application/x-ndjson' } }, () => say(WAKE))
      if (!r.ok) {
        const b = await r.json().catch(() => ({}))
        lock.current = false
        if (r.status === 409 && b.current) return watch({ current: b.current })
        setPhase('error', b.error || `The demo server answered ${r.status}.`)
        return
      }
      setPhase('running', 'Connected. Checking the vault…')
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
      if (end?.type !== 'done' && end?.type !== 'error') setPhase('error', 'The connection dropped before the end. The last run is shown below once it finishes.')
    } catch (e) {
      setPhase('error', `Could not reach the demo server (${e.message}). Try again in a minute.`)
    }
    lock.current = false
    const s = await loadStatus()
    const done = end?.type === 'done' && end.run
    if (done) {
      const m = money(cur)
      // after: the reset step's balance read, else the status balance once the run ended
      const after = m.after ?? cents(s?.balance)
      const left = m.start != null && after != null ? Math.max(0, m.start - after) : null
      const held = done.steps.filter(x => x.n >= 1 && x.n <= 3 && x.ok).length
      const good = STEPS.filter(([n]) => { const g = done.steps.filter(x => x.n === n); return g.length && g.every(x => x.ok) }).length
      const secs = cur.startedAt ? Math.round((cur.endedAt - cur.startedAt) / 1000) : null
      const text = [
        left != null ? `${dollars(left)} left the vault (${dollars(m.start)} before, ${dollars(after)} after).` : null,
        `${good} of 6 steps went as expected${secs != null ? ` in ${secs} s` : ''}.`,
        `1 guardian signature cancelled ${held} pending item${held === 1 ? '' : 's'}.`,
        done.ok ? 'Attack stopped.' : 'Some steps did not go as planned.',
      ].filter(Boolean).join(' ')
      setSummary(text); say(text)
      setTimeout(() => sumRef.current?.focus())
    }
  }

  const byN = n => steps.filter(s => s.n === n)
  const seen = steps.filter(s => s.n > 0).map(s => s.n)
  const next = seen.length ? Math.max(...seen) + 1 : 1
  const busy = ['connecting', 'waiting', 'running', 'watching'].includes(phase)
  const pre = steps.filter(s => s.n === 0)
  const lr = last?.lastRun
  const m = money(st)
  const showMoney = (phase !== 'idle' && phase !== 'connecting') || steps.length > 0
  const secsLeft = Math.max(0, Math.ceil((until - now) / 1000))

  return (
    <section aria-labelledby="h-live">
      <h1 id="h-live">{DRILL ? 'Watch a live demo' : 'What happened on chain'}</h1>
      {DRILL && <p className="lede">No wallet, no funds. Press the button and watch a real attack on a demo vault on {chain.name}: a stolen key pays a stranger, the assistant's key pays a planted invoice, the thief loosens the settings, and one guardian signature cancels it all. Every step links to its transaction.</p>}
      {!DRILL ? (
        <Proof />
      ) : <>
        <button className="primary" onClick={run} disabled={busy} aria-describedby="live-note">
          {phase === 'connecting' || phase === 'waiting' || phase === 'running' ? 'Attack running…' : phase === 'watching' ? 'Another run is going…' : steps.length ? 'Run the attack again' : 'Run the attack'}
        </button>
        <p id="live-note" className={`status${note === WAKE ? ' wait' : ''}`} role="status" aria-live="polite">{note}</p>
        {phase === 'waiting' && until > now && (
          <div className="card wait live-wait">
            <p>Starts in <strong>{secsLeft} s</strong>. The agent's new session is in its safety wait.</p>
            {st.waitFor > 0 && <progress max={st.waitFor} value={Math.max(0, st.waitFor - secsLeft)} aria-label="Safety wait" />}
          </div>
        )}
        {lr && phase === 'idle' && !steps.length && (
          <p className="muted">Last run {lr.ok ? 'passed' : 'failed'} at {new Date(lr.at).toLocaleString()}{last.vaultUrl ? <>, on <a href={last.vaultUrl} target="_blank" rel="noreferrer">this vault</a></> : ''}. Vault balance now {last.balance}.</p>
        )}
      </>}
      {showMoney && (
        <dl className="card live-money">
          <div><dt>Left the vault</dt><dd className={m.left == null ? 'unknown' : m.left === 0 ? 'zero' : 'lost'}>{m.left == null ? 'Checked at step 6' : dollars(m.left)}</dd></div>
          <div><dt>Attack payments held</dt><dd>{dollars(m.tried ?? 0)}</dd></div>
          <div><dt>Vault at start</dt><dd>{m.start == null ? 'Not read yet' : dollars(m.start)}</dd></div>
        </dl>
      )}
      {pre.map((s, i) => <p key={i} className="muted">Preflight: {s.outcome} <Tx s={s} /></p>)}
      {DRILL && <ol className="plainlist live-steps">
        {STEPS.map(([n, title, expect]) => {
          const got = byN(n), [state, label] = rowState(n, got, phase === 'running' || phase === 'watching', next)
          return (
            <li key={n} className={`card live-step ${state}`} aria-current={state === 'sending' ? 'step' : undefined}>
              <p className="beat-n">Step {n} of 6 · <span className={`badge ${state}`}>{label}</span></p>
              <h2>{title}</h2>
              <p className="muted">Expected: {expect}</p>
              {got.map((s, i) => (
                <p key={i}>
                  <strong>{s.event || (s.status === 'reverted' ? `Reverted${s.revertReason ? ` (${s.revertReason})` : ''}` : s.status)}</strong> <Tx s={s} />
                  <br /><span className="muted">{s.outcome}</span>
                </p>
              ))}
            </li>
          )
        })}
      </ol>}
      {summary && <p ref={sumRef} tabIndex={-1} className="card ok live-end"><strong>{summary}</strong></p>}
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

// Aevum's RPC takes 1 to 14 s and drops connections: retry each read, and give up after a minute.
const retry = async (f, n = 3) => { for (let i = 1; ; i++) try { return await f() } catch (e) { if (i >= n) throw e; await new Promise(r => setTimeout(r, 1000 * i)) } }
const deadline = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))])

// One HTTP request per round (JSON-RPC batch): far fewer chances for the RPC to drop one.
const rpc = createPublicClient({ chain, transport: http(undefined, { batch: true, timeout: 20000, retryCount: 1 }) })

async function readProof() {
  const head = await retry(() => rpc.getBlockNumber())
  const ranges = chunks(BigInt(D.startBlock || 0), head).flatMap(([fromBlock, toBlock]) => [D.vault, TEST_VAULT].map(address => ({ address, fromBlock, toBlock })))
  const logs = (await Promise.all(ranges.map(r => retry(() => rpc.getContractEvents({ ...r, abi: vaultAbi }))))).flat()
  const s = story(logs, knownPayees)
  const [balance, times] = await Promise.all([
    retry(() => rpc.readContract({ address: D.tUSD8, abi: tokenAbi, functionName: 'balanceOf', args: [D.vault] })).catch(() => null),
    Promise.all([...new Set(s.entries.map(e => e.block))].map(b => retry(() => rpc.getBlock({ blockNumber: b })).then(x => [b, Number(x.timestamp)], () => [b, null]))),
  ])
  const at = new Map(times)
  return { ...s, balance, entries: s.entries.map(e => ({ ...e, time: at.get(e.block) })) }
}

const when = t => t ? new Date(t * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'Time not read'

function Proof() {
  const [st, setSt] = useState({ phase: 'loading' })
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let on = true, again
    setSt(s => s.phase === 'fallback' ? { phase: 'retrying' } : { phase: 'loading' }) // keep the recorded list on screen while retrying
    const slow = setTimeout(() => on && setSt(s => s.phase === 'loading' ? { phase: 'slow' } : s), 8000)
    deadline(readProof(), 60000).then(r => on && setSt({ phase: 'done', ...r }), () => {
      if (!on) return
      setSt({ phase: 'fallback' })
      if (tries < 2) again = setTimeout(() => setTries(t => t + 1), 15000) // the RPC often answers a little later
    }).finally(() => clearTimeout(slow))
    return () => { on = false; clearTimeout(slow); clearTimeout(again) }
  }, [tries])

  const { phase } = st
  const list = phase === 'done' ? st.entries : phase === 'fallback' || phase === 'retrying' ? FALLBACK : null
  const note = {
    loading: `Reading the vault's history from ${chain.name}…`,
    slow: 'Still reading. The test network can take up to a minute to answer.',
    done: `Read from ${chain.name} just now: ${st.entries?.length} events.`,
    fallback: `Could not reach ${chain.name} just now. These are the recorded transactions; each link opens the explorer.`,
    retrying: `Trying ${chain.name} again. The recorded transactions stay below meanwhile.`,
  }[phase]
  return <>
    <p>The demo vault's real history, read from the chain in your browser. No server in between.</p>
    <p className={`status${phase === 'loading' || phase === 'done' ? '' : ' wait'}`} role="status" aria-live="polite">
      {note}
      {(phase === 'fallback' || phase === 'retrying') && <> <button type="button" className="small" onClick={() => setTries(t => t + 1)}>Try again</button></>}
    </p>
    {phase === 'done' && (
      <dl className="card live-money">
        <div><dt>Reached unknown addresses</dt><dd className={st.unknownTotal === 0n ? 'zero' : 'lost'}>{fmt(st.unknownTotal)}</dd></div>
        <div><dt>Payments held</dt><dd>{fmt(st.heldTotal)}</dd></div>
        <div><dt>In the vault now</dt><dd className={st.balance == null ? 'unknown' : ''}>{st.balance == null ? 'Not read' : fmt(st.balance)}</dd></div>
      </dl>
    )}
    {phase === 'done' && <p className="muted">Payments held is money sent to an account the vault did not know. It waited first, so it could be undone or cancelled.</p>}
    {list && (
      <ol className="plainlist live-steps" aria-label="What happened on the vault">
        {list.map((e, i) => (
          <li key={e.key} className="card live-step done">
            <p className="beat-n">{String(i + 1).padStart(2, '0')} · {e.time !== undefined ? when(e.time) : 'Recorded'}{e.test ? ' · Test vault' : ''}</p>
            <p className="live-what">{e.what}</p>
            <p className="muted">{e.amount != null && <>{fmt(e.amount)} · </>}<Tx s={{ txHash: e.hash, explorerUrl: txUrl(e.hash) }} /></p>
          </li>
        ))}
      </ol>
    )}
    <p><a href="story.html">See the whole attack, step by step</a></p>
    <p className="muted">Or check the <a href={PROOF} target="_blank" rel="noreferrer">raw proof</a>: every transaction hash, as JSON.</p>
  </>
}
