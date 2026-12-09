// Pure state for the #live page: folds the drill stream (NDJSON wait/start/step/done/error) into what the page shows.

export const initial = { phase: 'idle', steps: [], start: null, until: 0, note: '' }

// '$1.23' -> 123 (cents). The drill formats every amount with money() in drill/lib.mjs.
export const cents = s => { const m = /\$(\d+(?:\.\d+)?)/.exec(s || ''); return m ? Math.round(Number(m[1]) * 100) : null }
export const dollars = c => `$${(c / 100).toFixed(2)}`

export function reduce(st, ev, now = Date.now()) {
  switch (ev.type) {
    case 'reset': return { ...initial, phase: ev.phase || 'idle', note: ev.note ?? '' }
    case 'phase': return { ...st, phase: ev.phase, note: ev.note ?? st.note, until: ev.phase === 'error' ? 0 : st.until }
    case 'note': return { ...st, note: ev.note }
    case 'steps': return { ...st, steps: ev.steps || [] } // watching someone else's run via /drill/status
    case 'wait': return { ...st, phase: 'waiting', until: now + ev.seconds * 1000, waitFor: ev.seconds, note: `Waiting ${ev.seconds} seconds first. ${ev.why}` }
    case 'start': return { ...st, phase: 'running', until: 0, start: ev.balance, startedAt: now, note: `Started. The vault holds ${ev.balance}.` }
    case 'step': {
      const s = ev.step
      return { ...st, steps: [...st.steps, s], note: `${s.n ? `Step ${s.n} of 6` : 'Preflight'}: ${s.outcome}` }
    }
    case 'done': return { ...st, phase: 'done', until: 0, endedAt: now, steps: ev.run?.steps || st.steps }
    case 'error': return { ...st, phase: 'error', until: 0, steps: ev.steps || st.steps, note: `The drill stopped: ${ev.error}` }
    default: return st
  }
}

// What a timeline row shows, from the server's step objects for that step number.
export function rowState(n, got, running, next) {
  if (got.length) {
    if (got.some(s => !s.ok)) return ['failed', 'Failed']
    return got[0].status === 'reverted' ? ['reverted', 'Reverted, as expected'] : ['done', 'Done']
  }
  return running && n === next ? ['sending', 'Sending…'] : ['pending', 'Pending']
}

// The money figures, only from real step data: amounts the attackers tried (held payments in steps 1 and 2)
// and what left the vault (start balance minus the balance the reset step read back). null = not known yet.
// shortcut: reads amounts from the drill's outcome text; upgrade when drill steps carry an amount field.
export function money(st) {
  const tried = st.steps.filter(s => (s.n === 1 || s.n === 2) && s.ok).map(s => cents(s.outcome)).filter(c => c != null)
  const reset = st.steps.find(s => s.n === 6 && s.ok && /Balance untouched/.test(s.outcome))
  const start = cents(st.start), after = reset ? cents(reset.outcome.slice(reset.outcome.indexOf('Balance untouched'))) : null
  return {
    tried: tried.length ? tried.reduce((a, b) => a + b, 0) : null,
    left: start != null && after != null ? Math.max(0, start - after) : null,
    start, after,
  }
}
