import { useEffect, useRef, useState } from 'react'
import './shell-intro.css'

export const INTRO_SEEN = 'holdfast:introSeen' // e2e sets this to skip the intro

// One story: a small business paying suppliers. [lane tag, title, body]
const CARDS = [
  ['Known supplier: paid now', 'Known suppliers are paid at once',
    'Your business pays suppliers in stablecoins from a Holdfast vault. A supplier you know, who has posted a bond, is paid the moment you send.'],
  ['New payee: waits, can undo', 'A stranger or new bank details wait',
    'A payee Holdfast does not know, or an invoice that says "we changed banks", waits first. Tap Undo and the money stays with you. Your bill-pay assistant gets the same rule.'],
  ['Guardian: stops everything', 'Your guardian can stop everything',
    'Your guardian, say a partner or your accountant, holds a key a quantum computer cannot forge. One tap cancels every waiting payment and freezes the vault. They can never take money out.'],
]

// First-visit intro. A modal <dialog> traps focus and closes on Escape; any close counts as seen.
export default function Intro() {
  const [open] = useState(() => !localStorage.getItem(INTRO_SEEN))
  const [i, setI] = useState(0)
  const box = useRef(null), head = useRef(null)
  useEffect(() => { if (open) box.current.showModal() }, [open])
  useEffect(() => { if (open) head.current.focus() }, [i, open]) // read each new card out
  if (!open) return null
  const last = i === CARDS.length - 1
  const close = () => box.current.close()
  return (
    <dialog ref={box} className="intro" aria-labelledby="intro-h" aria-describedby="intro-p" onClose={() => localStorage.setItem(INTRO_SEEN, '1')}>
      <p className="beat-n">{i + 1} of {CARDS.length}</p>
      <ol className="intro-lanes" aria-hidden="true">
        {CARDS.map(([tag], k) => <li key={k} className={k === i ? 'on' : undefined}>{tag}</li>)}
      </ol>
      <h2 id="intro-h" tabIndex={-1} ref={head}>{CARDS[i][1]}</h2>
      <p id="intro-p">{CARDS[i][2]}</p>
      {/* Next stays the first control after the heading: e2e presses Tab, Enter */}
      {!last && <button className="primary" onClick={() => setI(i + 1)}>Next</button>}
      {!last && <button className="plain" onClick={close}>Skip</button>}
      {last && <>
        <a className="primary intro-go" href="#live" onClick={close} aria-describedby="intro-live">Watch the live demo</a>
        <p id="intro-live" className="muted intro-sub">No wallet needed. A stolen key pays a stranger, the payment is held, and one guardian signature cancels everything.</p>
        <a className="secondary intro-go" href="#demo" onClick={close}>Try it with test money</a>
        <a className="plain intro-go" href="#owner" onClick={close}>Start with My money</a>
      </>}
    </dialog>
  )
}
