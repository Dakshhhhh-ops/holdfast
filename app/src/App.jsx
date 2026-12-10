import { useEffect, useState } from 'react'
import Owner from './Owner'
import Guardian, { Pair } from './Guardian'
import Registry from './Registry'
import Demo from './Demo'
import Intro from './Intro'
import Live from './Live'
import { txUrl, short, gasless, storeKey, agentLog, usePoll, readVault, guardianUnfreeze, sharedDemo } from './lib'
import { PausedBanner, Status, useAction } from './parts'
import './shell-intro.css'

const TABS = { owner: ['My money', Owner], guardian: ['Guardian', Guardian], registry: ['Payees', Registry], demo: ['Try it', Demo] }
// #pair?vault=…&chain=… is the guardian's pairing screen, opened from a link. #live, the wallet-free drill, is a header link, not a tab
const VIEWS = { ...TABS, pair: ['Pair', Pair], live: ['Live demo', Live] }
// #payees is what the tab says, so accept it for the Payees screen
const route = () => { const h = location.hash.slice(1).split('?')[0], r = h === 'payees' ? 'registry' : h; return r in VIEWS ? r : 'owner' }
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
  useEffect(() => { document.title = `${VIEWS[tab][0]} · Holdfast` }, [tab])
  // always a keyed list, so resizing into or out of the pair keeps the open screen's state
  const shown = pair ? ['owner', 'guardian'] : [tab]
  return (
    <div className={pair ? 'phone pair' : wide && (tab === 'live' || tab === 'registry') ? 'phone wide-live' : 'phone'}>
      <Intro />
      <header className="top">
        <div className="shell-row">
          <p className="mark"><span className="knot" aria-hidden="true" />Holdfast</p>
          <a className="shell-live" href="#live" aria-current={tab === 'live' ? 'page' : undefined}>Live demo<span className="sr-only">, no wallet needed</span></a>
        </div>
        <nav aria-label="Sections">
          {Object.entries(TABS).map(([k, [label]]) => (
            // side by side on a wide screen, both shown tabs look open; aria-current stays on the routed one
            <a key={k} href={`#${k}`} aria-current={tab === k ? 'page' : undefined} className={pair && shown.includes(k) ? 'shell-shown' : undefined}>{label}</a>
          ))}
        </nav>
      </header>
      <PausedBanner />
      {sharedDemo && <FrozenBanner />}
      <main id="main">{shown.map(k => { const Screen = VIEWS[k][1]; return <Screen key={k} /> })}</main>
      <Proof log={all} />
    </div>
  )
}

// Shared demo vault left frozen by an earlier visitor: let the next one reset it from any tab.
function FrozenBanner() {
  const [frozen, , reload] = usePoll(() => readVault('frozen'))
  const a = useAction()
  if (!frozen) return null // once unfrozen the open screen shows it: Pay someone is back
  return (
    <div className="paused-banner">
      <p role="status">This demo vault is frozen: a visitor stopped mid-demo.</p>
      <button type="button" className="small" onClick={() => a.go(guardianUnfreeze, () => { reload(); return 'Unfrozen. You can pay again.' })} disabled={a.busy}>
        {a.spinning ? 'Unfreezing…' : 'Reset the demo: unfreeze (owner + guardian)'}
      </button>
      <Status msg={a.msg} ref={a.ref} />
    </div>
  )
}

function Hash({ h }) {
  if (!h) return <span className="proof-none">no hash</span>
  const url = txUrl(h)
  return url
    ? <a className="mono" href={url} target="_blank" rel="noreferrer" aria-label={`${short(h)}, view on explorer (opens new tab)`}>{short(h)}</a>
    : <span className="mono" title={h}>{short(h)}</span>
}

const MARK = { confirmed: '✓ done', reverted: '✗ refused', failed: '✗ not sent' }
const time = t => t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''

// Status first, then what happened, then the tx link: easy to scan down a column
function Row({ e }) {
  return <>
    <span className={`st ${e.status}`}>{MARK[e.status]}</span>
    <span className="proof-label">{e.label}</span>
    <span className="proof-meta"><Hash h={e.hash} /> {e.t ? <time dateTime={new Date(e.t).toISOString()}>{time(e.t)}</time> : null}</span>
  </>
}

// The sticky bar's height varies with its content and width; keep scroll-padding just above it so focus never lands
// under it. Module scope: a stable ref callback runs once per mounted bar, not on every render.
const fitProof = el => {
  if (!el) return
  const set = () => { document.documentElement.style.scrollPaddingBottom = `${Math.ceil(el.getBoundingClientRect().height) + 24}px` }
  set(); new ResizeObserver(set).observe(el)
}

function Proof({ log }) {
  const last = log[0]
  return (
    <footer className="proof" aria-label="Proof on chain" ref={fitProof}>
      <p className="proof-last" aria-live="polite">
        <span className="proof-tag">{gasless ? 'Proof · gasless' : 'Proof'}</span>
        {last ? <Row e={last} /> : <span className="proof-label">Every transaction appears here, with a link.</span>}
      </p>
      {log.length > 1 && (
        <details>
          <summary>All {log.length} transactions</summary>
          <ol className="proof-list">
            {log.map((e, i) => (
              <li key={i}>
                <Row e={e} />
                {e.note && <div className="muted small-note">{e.note}</div>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </footer>
  )
}
