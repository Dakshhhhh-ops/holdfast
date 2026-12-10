// Judge page motion. Without this file, or with reduced motion, the page shows every final state.
const reduce = matchMedia('(prefers-reduced-motion: reduce)')

if (!reduce.matches) {
  document.documentElement.classList.add('live')

  // One-time reveals: the flow draws, the proof rows settle.
  const io = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target) }
  }, { threshold: 0.2 })
  document.querySelectorAll('[data-reveal]').forEach(el => io.observe(el))

  // The pinned cancel scene, phases by scroll progress p (see .design/DESIGN.md).
  const scene = document.getElementById('scene')
  const rows = [...scene.querySelectorAll('.q-row')]
  const digits = [...scene.querySelectorAll('.roll .d')]
  let last = ''

  const frame = () => {
    const r = scene.getBoundingClientRect()
    const p = Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - innerHeight)))
    // starts with 4 rows queued so the ledger is never an empty box as it pins
    const n = p >= 0.45 ? 20 : 4 + Math.floor((p / 0.45) * 16 + 0.0001)
    const struck = p >= 0.6, left = p >= 0.75
    scene.style.setProperty('--sig', Math.min(1, Math.max(0, (p - 0.45) / 0.15)).toFixed(3))
    const key = `${n}${struck}${left}`
    if (key === last) return
    last = key
    rows.forEach((el, i) => el.classList.toggle('on', i < n))
    scene.toggleAttribute('data-struck', struck)
    scene.toggleAttribute('data-left', left)
    // 0.10 tUSD8 per queued row, in hundredths; rolls to 0.00 once nothing can leave.
    const v = left ? 0 : n * 10
    ;[Math.floor(v / 100), Math.floor(v / 10) % 10, v % 10].forEach((d, i) => digits[i].style.setProperty('--d', d))
  }

  let queued = false
  const tick = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; frame() }) } }
  addEventListener('scroll', tick, { passive: true })
  addEventListener('resize', tick)
  frame()
}
