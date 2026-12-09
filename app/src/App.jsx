import { useEffect, useState } from 'react'
import Owner from './Owner'
import Guardian, { Pair } from './Guardian'
import Registry from './Registry'
import Demo from './Demo'
import Intro from './Intro'
import Live from './Live'
import { txUrl, short, gasless, storeKey, agentLog, usePoll } from './lib'
import { PausedBanner } from './parts'

const TABS = { owner: ['My money', Owner], guardian: ['Guardian', Guardian], registry: ['Payees', Registry], demo: ['Try it', Demo] }
// #pair?vault=…&chain=… is the guardian's pairing screen, opened from a link; #live is the wallet-free drill. Neither is in the nav
const VIEWS = { ...TABS, pair: ['Pair', Pair], live: ['Live demo', Live] }
const route = () => { const r = location.hash.slice(1).split('?')[0]; return r in VIEWS ? r : 'owner' }
// On a wide screen My money and Guardian sit side by side, so one screen shows the hold and the cancel
const WIDE = matchMedia('(min-width: 1100px)')

export default function App() {
  const [tab, setTab] = useState(route)
  const [wide, setWide] = useState(WIDE.matches)
  useEffect(() => { const f = () => setWide(WIDE.matches); WIDE.addEventListener('change', f); return () => WIDE.removeEventListener('change', f) }, [])
  const [log, setLog] = useState(() => JSON.parse(localStorage.getItem(storeKey('proof')) || '[]'))
  useEffect(() => { const f = () => setTab(route()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  useEffect(() => {
    const f = e => setLog(l => { const n = [e.detail, ...l].slice(0, 80); localStorage.setItem(storeKey('proof'), JSON.stringify(n)); return n })
    addEventListener('hf-proof', f)
    return () => removeEventListener('hf-proof', f)
  }, [])
  // bill-pay agent's own log, shown alongside (display only, not stored)
  const [agent] = usePoll(agentLog, 5000)
  const all = [...log, ...(agent || []).map(r => ({
    label: `Assistant: ${r.invoice} · ${r.outcome}`, hash: r.txHash, t: Date.parse(r.ts),
    status: !r.txHash ? 'failed' : /^refused/.test(r.outcome) ? 'reverted' : 'confirmed', note: r.decision,
  }))].sort((a, b) => b.t - a.t)
  const pair = wide && (tab === 'owner' || tab === 'guardian')
  // always a keyed list, so resizing into or out of the pair keeps the open screen's state
  const shown = pair ? ['owner', 'guardian'] : [tab]
  return (
    <div className={pair ? 'phone pair' : 'phone'}>
      <Intro />
      <header className="top">
        <p className="mark"><span className="knot" aria-hidden="true" />Holdfast</p>
        <nav aria-label="Sections">
          {Object.entries(TABS).map(([k, [label]]) => (
            <a key={k} href={`#${k}`} aria-current={tab === k ? 'page' : undefined}>{label}</a>
          ))}
        </nav>
      </header>
      <PausedBanner />
      <main id="main">{shown.map(k => { const Screen = VIEWS[k][1]; return <Screen key={k} /> })}</main>
      <Proof log={all} />
    </div>
  )
}

function Hash({ h }) {
  if (!h) return <span>no hash</span>
  const url = txUrl(h)
  return url ? <a className="mono" href={url} target="_blank" rel="noreferrer">{short(h)}</a> : <span className="mono" title={h}>{short(h)}</span>
}

const MARK = { confirmed: '✓', reverted: '✗ refused', failed: '✗ not sent' }

function Proof({ log }) {
  const last = log[0]
  return (
    <footer className="proof" aria-label="Proof on chain">
      <p className="proof-last" aria-live="polite">
        <span className="proof-tag">{gasless ? 'Proof · gasless' : 'Proof'}</span>
        {last ? <><span className="proof-label">{last.label}</span> <Hash h={last.hash} /> <span className={`st ${last.status}`}>{MARK[last.status]}</span></> : <span className="proof-label">Transactions will appear here.</span>}
      </p>
      {log.length > 1 && (
        <details>
          <summary>All {log.length} transactions</summary>
          <ol>
            {log.map((e, i) => (
              <li key={i}>
                <span>{e.label}</span> <Hash h={e.hash} /> <span className={`st ${e.status}`}>{MARK[e.status]}</span>
                {e.note && <div className="muted small-note">{e.note}</div>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </footer>
  )
}
