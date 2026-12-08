import { readFileSync } from 'node:fs'

// Dev only: serves the bill-pay agent's output (agent/out/log.jsonl, identity.json) at /agent/* for the proof strip.
const agentOut = {
  name: 'agent-out',
  configureServer(server) {
    server.middlewares.use('/agent/', (req, res, next) => {
      const f = req.url.split('?')[0].slice(1)
      if (!['log.jsonl', 'identity.json'].includes(f)) return next()
      try { res.setHeader('content-type', 'application/json'); res.end(readFileSync(new URL(`../agent/out/${f}`, import.meta.url))) }
      catch { res.statusCode = 404; res.end() }
    })
  },
}

export default { server: { port: 5173 }, plugins: [agentOut] }
