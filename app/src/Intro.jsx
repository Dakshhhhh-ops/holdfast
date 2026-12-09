import { useEffect, useRef, useState } from 'react'

export const INTRO_SEEN = 'holdfast:introSeen' // e2e sets this to skip the intro

const CARDS = [
  ['Your savings, in a safe account', 'Holdfast keeps your money in a vault. Paying a verified business, like your pharmacy, works at once.'],
  ['Someone you trust can stop a payment', 'Your guardian, say a son or daughter, can cancel waiting payments and freeze the account with one tap. They can never take money out.'],
  ['New payees wait, so you can undo', "Pay someone Holdfast doesn't know and the money waits a few minutes first. Tap Undo and it stays with you. Try it under My money, then Pay someone."],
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
      <h2 id="intro-h" tabIndex={-1} ref={head}>{CARDS[i][0]}</h2>
      <p id="intro-p">{CARDS[i][1]}</p>
      <button className="primary" onClick={last ? close : () => setI(i + 1)}>{last ? 'Start' : 'Next'}</button>
      {!last && <button className="plain" onClick={close}>Skip</button>}
      {last && <a className="plain" href="#live" onClick={close}>Or watch the live demo, no wallet needed</a>}
    </dialog>
  )
}
