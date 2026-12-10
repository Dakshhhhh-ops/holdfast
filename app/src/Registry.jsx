import { useEffect, useState } from 'react'
import { isAddress } from 'viem'
import { D, ready, payees, usePoll, useNow, readReg, rotations, fmt, short, left, clock, addrUrl, why } from './lib'
import { Fig, NotConnected, Roll } from './parts'
import { payeeDetail, windowLabel, nameKey } from './registry-read'
import { trust } from './registry-trust'

export default function Registry() {
  const [q, setQ] = useState('')
  const [rows] = usePoll(() => Promise.all(payees.map(async p => ({ address: p.address, ...(await payeeDetail(p.address)), name: p.name }))), 8000)
  const [rots] = usePoll(rotations, 8000)
  const [span] = usePoll(windowLabel, 60000)
  const moving = new Set((rots || []).map(r => r.oldAddr?.toLowerCase()))
  const [hit, setHit] = useState(null)
  const now = useNow()
  const query = q.trim()

  // Ask the registry itself: it matches names after folding lookalikes (1→l, 0→o, …).
  useEffect(() => {
    setHit(null)
    if (!ready || query.length < 3) return
    let on = true
    const t = setTimeout(async () => {
      try {
        if (isAddress(query)) { const i = await payeeDetail(query); on && setHit({ address: query, ...i }); return }
        const p = await readReg('payeeByName', [query])
        if (!on || !p || /^0x0+$/.test(p.addr)) return on && setHit({ none: true })
        setHit({ address: p.addr, ...(await payeeDetail(p.addr)), lookalike: p.name.toLowerCase() !== query.toLowerCase() })
      } catch (e) { on && setHit({ error: why(e) }) }
    }, 350)
    return () => { on = false; clearTimeout(t) }
  }, [query])

  const shown = (rows || []).filter(r => !query || r.name.toLowerCase().includes(query.toLowerCase()) || r.address.toLowerCase() === query.toLowerCase())

  return (
    <section aria-labelledby="h-r">
      <h1 id="h-r">Verified payees</h1>
      <p className="lede">Each verified payee puts up a bond. Payments to them arrive instantly, up to that bond each month.</p>
      <p className="muted">Your own instant limit in Settings also applies. Anything not instant waits so you can undo.</p>
      <NotConnected />
      <label className="field">Find a payee
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Name or account number" autoComplete="off" />
      </label>
      <div aria-live="polite">
        {hit?.lookalike && <p className="card bad"><strong>Careful.</strong> “{query}” looks like the verified payee “{hit.name}”. Names that look alike can't be registered, so this is not them.</p>}
        {hit?.none && !shown.length && <p className="card wait">No verified payee by that name. Payments to them will wait so you can undo.</p>}
        {hit?.error && <p className="hint bad">{hit.error}</p>}
      </div>
      <ul className="plainlist">
        {shown.map(r => <PayeeCard key={r.address} p={r} span={span} rotating={moving.has(r.address.toLowerCase())} />)}
        {hit?.registered && !shown.some(r => r.address.toLowerCase() === hit.address.toLowerCase()) && !hit.lookalike && <PayeeCard p={hit} span={span} rotating={moving.has(hit.address.toLowerCase())} />}
      </ul>

      <NameCheck />

      <h2 className="ledger-h">Account changes waiting</h2>
      {!rots?.length ? <p className="muted">None right now.</p> : (
        <ul className="plainlist">
          {rots.map(r => (
            <li key={r.hash} className="card wait">
              <p><strong>{r.name}</strong> asked to move to a new account <span className="mono">{short(r.newAddr)}</span>.</p>
              <p>{r.eta * 1000 > now ? <>Takes effect at <Fig>{clock(r.eta)}</Fig> · <strong><Roll text={left(r.eta, now)} /></strong> left to object</> : 'Waiting time is over.'}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function PayeeCard({ p, span, rotating }) {
  const t = trust(p, fmt, rotating)
  const used = p.registered ? p.bond - p.capacity : 0n
  const pct = p.bond ? Number((p.capacity * 100n) / p.bond) : 0
  const url = addrUrl(p.address)
  const id = `cap-${p.address}`
  return (
    <li className="card payee">
      <p className="big">{p.name}</p>
      <p className={`badge ${t.instant ? 'ok' : 'wait'}`}>{t.badge}</p>
      <p><strong>{t.head}</strong></p>
      {p.registered && <>
        <p>Bond <strong className="fig">{fmt(p.bond)}</strong></p>
        <div className="bar" role="meter" aria-label="Instant room left" aria-describedby={id} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}
          aria-valuetext={`${fmt(p.capacity)} of ${fmt(p.bond)} left`}>
          <span style={{ width: `${pct}%` }} />
        </div>
        <p className="muted" id={id}><Fig>{fmt(p.capacity)}</Fig> of <Fig>{fmt(p.bond)}</Fig> left for instant payments. <Fig>{fmt(used)}</Fig> used{span ? ` in the last ${span}` : ''}.</p>
      </>}
      {t.warn.map(w => <p key={w} className="hint wait"><strong>Check first.</strong> {w}</p>)}
      {p.agent?.linked && <p>
        <span className={`badge ${p.agent.live ? 'ok' : 'wait'}`}>{p.agent.live ? 'ERC-8004 verified' : 'ERC-8004 link out of date'}</span>{' '}
        {addrUrl(D.identity)
          ? <a href={addrUrl(D.identity)} target="_blank" rel="noreferrer">Agent #{String(p.agent.agentId)}<span className="sr-only"> (opens the identity registry in a new tab)</span></a>
          : <>Agent #{String(p.agent.agentId)}</>}
        {!p.agent.live && <span className="muted"> The identity record no longer points at this account.</span>}
      </p>}
      <p className="muted mono">{url ? <a href={url} target="_blank" rel="noreferrer">{short(p.address)}</a> : short(p.address)}</p>
    </li>
  )
}

// Asks the registry's own normalize view, so the keys shown are the ones the contract compares.
function NameCheck() {
  const base = payees.find(p => /kestrel haulage/i.test(p.name))?.name || payees[0]?.name
  const look = base && (base.replace('l', '1') !== base ? base.replace('l', '1') : base.replace(/o/i, '0'))
  const [keys, setKeys] = useState(null)
  if (!ready || !base || look === base) return null
  const open = e => {
    if (!e.currentTarget.open || keys) return
    Promise.all([nameKey(base), nameKey(look)]).then(k => setKeys({ k }), err => setKeys({ error: why(err) }))
  }
  return (
    <details onToggle={open}>
      <summary>How the name check works</summary>
      <p>Before it compares names, the registry drops spaces, dots, dashes and underscores, makes letters lower case, and reads 1, i and | as l, 0 as o, 3 as e, 5 and $ as s, 7 as t, @ as a, rn as m and vv as w. Two names that end up the same are the same name.</p>
      {!keys ? <p className="muted">Asking the registry…</p> : keys.error ? <p className="hint bad">{keys.error}</p> : (
        <>
          <dl>
            <dt>“{base}”</dt><dd className="mono">{keys.k[0].slice(0, 18)}…</dd>
            <dt>“{look}”</dt><dd className="mono">{keys.k[1].slice(0, 18)}…</dd>
          </dl>
          <p><strong>{keys.k[0] === keys.k[1] ? 'Same key, so the second name can never be registered.' : 'Different keys, so these count as different names.'}</strong></p>
        </>
      )}
    </details>
  )
}
