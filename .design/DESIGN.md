# Holdfast design system

## Taste (from taste.md)
IS: precise (exact numbers and times, hairline rules, ledger alignment), calm (whitespace, few colours, motion that settles), steadfast (heavy, deliberate motion, solid ink).
NEVER: crypto-hype (neon, glowing coins, rocket talk), cute (mascots, bounce, emoji), corporate SaaS template (icon-card grids, stock blobs, fade-up on every section).
Feel in motion: a vault door and a rubber stamp. Firm ease-out, no overshoot. Material: paper, ink, stamp, ledger rule, security-print paper.
Lines not to cross: real numbers are never hidden behind animation; no invented users, pilots or results; text readable within 2 s; no autoplay sound.

## Direction: Statement
The page reads like a bank statement that defends itself. Type shows state: waiting = italic, muted; settled = roman ink; cancelled = roman with a drawn strike-through.

## Tokens (extend app/src/styles.css; never replace the AA-checked colours)
- Colours: existing --desk, --paper, --card, --ink, --muted, --line, --brand, --wait*, --ok*, --bad*, --gold, --focus; dark mode as in styles.css.
- Added: --rule: 1px solid var(--ink) at 18% (hairline); --guilloche: an inline SVG sine-line pattern in ink at 4% opacity, only behind the hero slip and the cancel scene.
- Type: display = var(--serif) (Iowan Old Style / Palatino), fluid clamp(2.4rem, 6vw + 1rem, 6.5rem) for the one big line per section; body = var(--sans); labels and figures = var(--mono), 0.72rem uppercase, letter-spacing .08em, in [ BRACKETS ]; amounts, times and hashes always mono with tabular-nums.
- Space: existing --s1..--s6 plus --s7: 48px, --s8: 80px, --s9: 128px for section rhythm. Grid: 12 columns desktop, ledger rows on a 4-column grid (date | what | to | amount).
- Radius: 0 for ledger and stamp elements; existing --r-* for app controls.

## Motion
- Durations: --d-ui 180ms, --d-move 560ms, --d-scene 900ms, --d-stamp 180ms.
- Easings: --ease-firm cubic-bezier(.2,.8,.2,1) (default), --ease-stamp cubic-bezier(.7,0,.3,1) (the snap). No overshoot anywhere.
- Stagger: ledger rows 40ms apart, max 12 staggered, the rest appear together.
- Scroll: one pinned scene only (the cancel scene). Other sections reveal once (IntersectionObserver class toggle, or animation-timeline: view() behind @supports). No scrub except the cancel scene.
- Reduced motion: no pinning, no travel; rows and strikes appear in their final state; counters show final values.

## Signature moment: one signature cancels twenty
Sticky stage, about 300vh of scroll on desktop, 220vh on phone. Phases by progress p:
0 to .45: twenty queued payments from a stolen key fill the ledger, italic and muted, each with "undo until" time; a total counts up.
.45 to .6: a guardian signature line draws (SVG stroke) with the label [ ONE LAMPORT SIGNATURE, 16,420 BYTES ].
.6 to .75: in one --d-stamp snap every row gets a strike-through and a stamp "CANCELLED" lands over the block.
.75 to 1: the counter rolls to $0.00 left the vault; link to the real tx 0x0cc5...21ea on the explorer.
Fallback (reduced motion or no JS): the final state, all twenty struck, with the same text and link.

## Components
Masthead with 1px rule and mono labels; hero slip (a payment slip with the undo-until clock ticker); hairline flow diagram (agent -> vault -> payee, gate mark, dashed while waiting); ledger rows; stamp; proof table (real addresses and txs from README); caption row CTAs as text links "Open the live app [+]" and "See it on the Aevum explorer [+]"; focus ring = corner-tick brackets (four 8px corner marks in --focus) plus the existing outline for forms; footer colophon with repo, docs and licence.
