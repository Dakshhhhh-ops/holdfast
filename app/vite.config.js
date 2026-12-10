import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Dev only: serves the bill-pay agent's output (agent/out/log.jsonl, identity.json, invoices/<invoiceHash>.txt) at /agent/*
// for the proof strip and the invoice text behind an assistant payment.
const agentOut = {
  name: 'agent-out',
  configureServer(server) {
    server.middlewares.use('/agent/', (req, res, next) => {
      const f = req.url.split('?')[0].slice(1)
      const invoice = /^invoices\/0x[0-9a-f]{64}\.txt$/.test(f)
      if (!invoice && !['log.jsonl', 'identity.json'].includes(f)) return next()
      try { res.setHeader('content-type', invoice ? 'text/plain; charset=utf-8' : 'application/json'); res.end(readFileSync(new URL(`../agent/out/${f}`, import.meta.url))) }
      catch { res.statusCode = 404; res.end() }
    })
  },
}

// Two pages: the app (index.html) and the judge story page (story.html).
export default {
  server: { port: 5173 },
  plugins: [agentOut],
  build: { rollupOptions: { input: { main: fileURLToPath(new URL('index.html', import.meta.url)), story: fileURLToPath(new URL('story.html', import.meta.url)) } } },
}
