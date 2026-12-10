# Brief

Subject: Holdfast, a stablecoin vault on Aevum for small businesses that pay suppliers. A stolen key or a fooled bill-pay agent can propose a payment but cannot finish it: new payees wait in an undo window, a guardian with a hash-based (Lamport) key cancels everything in one signature, known bonded suppliers are paid at once.

Audience: hackathon judges (Aevum Builder Challenge, scoring innovation, UX, technical quality, utility, safety, demo, docs), skimming on a laptop or phone in under 2 minutes. Second: small-business owners and their bookkeepers.

One job: in 60 seconds, make a judge understand "the agent can be fooled, the money still waits" and see it is real on Aevum. Primary CTA: "Open the live app". Secondary: "See it on the Aevum explorer".

The subject's world: cheque holds and bank stamps, the "undo until 14:32" clock, a ledger line struck through, a safe-deposit slot, a wax seal, a hash chain (one-time keys used and burned), invoices and the fake "we changed banks" email, the moment 20 queued payments are cancelled by one signature. It moves like a bank vault door: heavy, precise, then still. Sound: a stamp, a latch.

Dials: CRAZINESS 6, MOTION 6, DENSITY 4. Craziness held below 8 on purpose: this is a money-safety product and trust comes first.

Hard constraints: Vite 8 + React 19, no framework change. Existing tokens in app/src/styles.css are WCAG AA checked; keep them, extend them. Phone-first app screens must keep passing scripts/local-e2e.mjs (48 steps, axe, light and dark, 320 to 1280 px). New judge page is a separate Vite entry so the app flow is untouched. Real facts only (from README.md, docs/deployment.md); no invented users, quotes or numbers. Deadline 11 Dec 2026 08:00 UTC; ship by 10 Dec 22:00 UTC.
