import { useEffect, useState } from 'react'
import { isAddress } from 'viem'
import { D, ready, payees, usePoll, useNow, payeeInfo, readReg, rotations, fmt, short, left, clock, addrUrl, why } from './lib'
import { NotConnected } from './parts'

export default function Registry() {
  const [q, setQ] = useState('')
  const [rows] = usePoll(() => Promise.all(payees.map(async p => ({ address: p.address, ...(await payeeInfo(p.address)), name: p.name }))), 8000)
  const [rots] = usePoll(rotations, 8000)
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
        if (isAddress(query)) { const i = await payeeInfo(query); on && setHit({ address: query, ...i }); return }
        const p = await readReg('payeeByName', [query])
        if (!on || !p || /^0x0+$/.test(p.addr)) return on && setHit({ none: true })
        setHit({ address: p.addr, ...(await payeeInfo(p.addr)), lookalike: p.name.toLowerCase() !== query.toLowerCase() })
      } catch (e) { on && setHit({ error: why(e) }) }
    }, 350)
    return () => { on = false; clearTimeout(t) }
  }, [query])

  const shown = (rows || []).filter(r => !query || r.name.toLowerCase().includes(query.toLowerCase()) || r.address.toLowerCase() === query.toLowerCase())

  return (
    <section aria-labelledby="h-r">
      <h1 id="h-r">Verified payees</h1>
      <p className="lede">Each verified payee puts up a bond. Payments to them arrive instantly, up to that bond each month.</p>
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
        {shown.map(r => <PayeeCard key={r.address} p={r} />)}
        {hit?.registered && !shown.some(r => r.address.toLowerCase() === hit.address.toLowerCase()) && !hit.lookalike && <PayeeCard p={hit} />}
      </ul>

      <h2>Account changes waiting</h2>
      {!rots?.length ? <p className="muted">None right now.</p> : (
        <ul className="plainlist">
          {rots.map(r => (
            <li key={r.hash} className="card wait">
              <p><strong>{r.name}</strong> asked to move to a new account <span className="mono">{short(r.newAddr)}</span>.</p>
              <p>{r.eta * 1000 > now ? <>Takes effect at {clock(r.eta)} · <strong>{left(r.eta, now)}</strong> left to object</> : 'Waiting time is over.'}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function PayeeCard({ p }) {
  const instant = p.registered && !p.custodial && !p.unbonding
  const pct = p.bond ? Number((p.capacity * 100n) / p.bond) : 0
  const url = addrUrl(p.address)
  return (
    <li className="card payee">
      <p className="big">{p.name}</p>
      <p className={`badge ${instant ? 'ok' : 'wait'}`}>{!p.registered ? 'Not verified' : p.custodial ? 'Exchange account: always waits' : p.unbonding ? 'Leaving: always waits' : 'Verified · instant'}</p>
      {p.registered && <>
        <p>Bond <strong>{fmt(p.bond)}</strong></p>
        <div className="bar" role="meter" aria-label="Instant room left" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <span style={{ width: `${pct}%` }} />
        </div>
        <p className="muted">{fmt(p.capacity)} of {fmt(p.bond)} can still arrive instantly this month</p>
      </>}
      {p.agent?.linked && <p>
        <span className={`badge ${p.agent.live ? 'ok' : 'wait'}`}>{p.agent.live ? 'ERC-8004 verified' : 'ERC-8004 link out of date'}</span>{' '}
        {addrUrl(D.identity)
          ? <a href={addrUrl(D.identity)} target="_blank" rel="noreferrer">Agent #{String(p.agent.agentId)}</a>
          : <>Agent #{String(p.agent.agentId)}</>}
      </p>}
      <p className="muted mono">{url ? <a href={url} target="_blank" rel="noreferrer">{short(p.address)}</a> : short(p.address)}</p>
    </li>
  )
}
