// Generates docs/api.md: contract API (ABI + NatSpec + selectors + EIP-712), relayer HTTP API and agent CLI.
// Usage (repo root):  node scripts/gen-api.mjs            build with forge, then write docs/api.md
//                     node scripts/gen-api.mjs --no-build  reuse the last build in the temp out dir
// Env: FORGE (forge binary), HF_CONTRACTS (contracts dir to build, default ./contracts).
// Builds into <tmp>/holdfast-gen-api so it never touches contracts/out. Output is deterministic (no timestamps).
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { join, dirname } from 'node:path'
import { tmpdir, homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const { keccak256, toHex, toFunctionSelector, toEventSelector } = createRequire(join(ROOT, 'relayer', 'package.json'))('viem')
const CONTRACTS = process.env.HF_CONTRACTS || join(ROOT, 'contracts')
const BUILD = join(tmpdir(), 'holdfast-gen-api')
const OUT = join(BUILD, 'out')
const CONTRACT_NAMES = ['HoldfastVault', 'HoldfastFactory', 'PayeeBondRegistry', 'LamportLib']
const read = p => readFileSync(p, 'utf8')

function forgeBin() {
  if (process.env.FORGE) return process.env.FORGE
  const local = join(homedir(), '.foundry', 'bin', process.platform === 'win32' ? 'forge.exe' : 'forge')
  return existsSync(local) ? local : 'forge'
}

if (!process.argv.includes('--no-build')) {
  mkdirSync(BUILD, { recursive: true })
  console.log(`forge build -> ${OUT}`)
  execFileSync(forgeBin(), ['build', '--root', CONTRACTS, '--out', OUT, '--cache-path', join(BUILD, 'cache'), '--skip', 'test', '--skip', 'script'], { stdio: ['ignore', 'inherit', 'inherit'] })
}

// ---------- contracts ----------

const typeStr = p => p.type.startsWith('tuple') ? `(${p.components.map(typeStr).join(',')})${p.type.slice(5)}` : p.type
const sigOf = item => `${item.name}(${item.inputs.map(typeStr).join(',')})`
const structName = p => p.internalType?.match(/^struct (?:\w+\.)?(\w+)/)?.[1]
const shownType = p => (structName(p) ? structName(p) + p.type.slice(5) : p.internalType?.startsWith('enum ') ? `${p.internalType.split('.').pop()} /*${p.type}*/` : p.internalType?.startsWith('contract ') ? `${p.type} /*${p.internalType.slice(9)}*/` : p.type)
const params = (ps, ev) => ps.map(p => `${shownType(p)}${ev && p.indexed ? ' indexed' : ''}${p.name ? ' ' + p.name : ''}`).join(', ')
const md = s => String(s).replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')

// The source text of `function name(...)` up to the next function / end of contract.
function fnSource(src, name) {
  const i = src.search(new RegExp(`\\bfunction\\s+${name}\\s*\\(`))
  if (i < 0) return null
  const rest = src.slice(i + 1)
  const j = rest.search(/\n\s*(function\s|\/\/ ----|\}\s*$)/)
  return src.slice(i, j < 0 ? undefined : i + 1 + j)
}

// Trailing `// note` on the line that declares `name` (state var, error, event).
function trailing(src, kind, name) {
  const re = kind === 'var' ? new RegExp(`^[^\\n]*\\bpublic\\b[^\\n(]*\\b${name}\\b[^\\n]*?;\\s*//\\s*([^\\n]+)`, 'm')
    : new RegExp(`^\\s*${kind}\\s+${name}\\s*\\([^\\n]*?;\\s*//\\s*([^\\n]+)`, 'm')
  return src.match(re)?.[1]?.trim()
}

function whoMayCall(fn, src, typehashes) {
  if (['view', 'pure'].includes(fn.stateMutability)) return 'Anyone (read-only).'
  const body = fnSource(src, fn.name)
  if (!body) return 'Inherited; see its NatSpec.'
  const who = []
  if (/\bonlyArbiter\b/.test(body)) who.push('Arbiter only (`NotArbiter` otherwise).')
  if (/\bonlyOwner\b/.test(body)) who.push('Registry owner only (OpenZeppelin `Ownable`).')
  if (/msg\.sender\s*!=\s*owner\)\s*revert NotOwner/.test(body)) who.push('Only the `owner` it names: `msg.sender` must equal `owner` (`NotOwner`).')
  if (/vaults\[msg\.sender\]/.test(body)) who.push('Vaults the registry owner authorised via `setVault` (`NotVault` otherwise).')
  if (/_idOrRevert\(msg\.sender\)/.test(body)) who.push('The registered payee, as `msg.sender` (`NotPayee` otherwise).')
  const th = [...body.matchAll(/\b(\w+_TYPEHASH)\b/g)].map(m => typehashes.find(t => t.name === m[1])?.type).filter(Boolean)
  if (/\b_auth\(/.test(body)) who.push(`Anyone may submit (e.g. the relayer); authorised by the vault owner's EIP-712 \`${th[0]}\` signature, or sent by the owner directly with an empty \`sig\`. Nonce is single-use.`)
  else if (/_hashTypedDataV4\(/.test(body)) who.push(`Anyone may submit; authorised by an active session key's EIP-712 \`${th[0]}\` signature.`)
  if (/\b_guardian\(/.test(body)) who.push(`${/\b_auth\(/.test(body) ? 'Also needs' : 'Anyone may submit; needs'} the guardian's one-time Lamport signature (\`guardianPkHash\` rotates to \`nextPkHash\`).`)
  if (/ownerRecoveryHash\)\s*revert BadRecovery/.test(body)) who.push("Needs the owner's one-time recovery secret `s` (`BadRecovery` otherwise).")
  if (!who.length) who.push(/msg\.sender/.test(body) ? 'Anyone; acts for `msg.sender`.' : 'Anyone (permissionless).')
  return who.join(' ')
}

function contractSection(name) {
  const art = JSON.parse(read(join(OUT, `${name}.sol`, `${name}.json`)))
  const src = read(join(CONTRACTS, 'src', `${name}.sol`))
  const { userdoc = {}, devdoc = {} } = art.metadata.output
  const abi = art.abi
  const L = [`## ${name}`, '', `Source: \`contracts/src/${name}.sol\``, '']
  if (userdoc.notice) L.push(userdoc.notice, '')
  if (devdoc.details) L.push(devdoc.details, '')

  const domain = src.match(/EIP712\(\s*"([^"]+)"\s*,\s*"([^"]+)"\s*\)/)
  const typehashes = [...src.matchAll(/bytes32\s+public\s+constant\s+(\w+_TYPEHASH)\s*=\s*keccak256\(\s*"([^"]+)"\s*\)/g)]
    .map(([, n, s]) => ({ name: n, type: s.slice(0, s.indexOf('(')), str: s, hash: keccak256(toHex(s)) }))

  const ctor = abi.find(i => i.type === 'constructor')
  if (ctor) L.push('### Constructor', '', '```solidity', `constructor(${params(ctor.inputs)})`, '```', '')

  if (domain) {
    L.push('### EIP-712', '', `Domain: \`name = "${domain[1]}"\`, \`version = "${domain[2]}"\`, \`chainId\` = the chain's id, \`verifyingContract\` = the vault address (\`domainSeparator()\` returns it).`, '',
      'Arrays inside a struct (e.g. `address[] payees`) are hashed as `keccak256(abi.encodePacked(array))`, per EIP-712.', '',
      '| Constant | Type string | Typehash |', '|---|---|---|')
    for (const t of typehashes) L.push(`| \`${t.name}\` | \`${t.str}\` | \`${t.hash}\` |`)
    L.push('')
  }

  // shortcut: overloads share a name in fnSource/whoMayCall; none exist today, split by signature if one is added.
  const fns = abi.filter(i => i.type === 'function').sort((a, b) => sigOf(a).localeCompare(sigOf(b)))
  const writes = fns.filter(f => !['view', 'pure'].includes(f.stateMutability)), reads = fns.filter(f => !writes.includes(f))
  if (!fns.length) L.push('No external or public functions: an internal library, inlined into the contracts that use it.', '')
  const structs = new Map()
  const collect = ps => ps.forEach(p => { if (structName(p) && p.components) { structs.set(structName(p), p.components); collect(p.components) } })
  for (const [title, list] of [['Functions (state-changing)', writes], ['Functions (read-only)', reads]]) {
    if (!list.length) continue
    L.push(`### ${title}`, '')
    for (const f of list) {
      const sig = sigOf(f), sel = art.methodIdentifiers[sig]
      assert.equal('0x' + sel, toFunctionSelector(sig), `selector mismatch for ${name}.${sig}`)
      collect(f.inputs); collect(f.outputs)
      L.push(`#### \`${f.name}\``, '', '```solidity',
        `function ${f.name}(${params(f.inputs)}) external${f.stateMutability === 'nonpayable' ? '' : ' ' + f.stateMutability}${f.outputs.length ? ` returns (${params(f.outputs)})` : ''}`,
        '```', '', `- Selector: \`0x${sel}\``, `- Who may call: ${whoMayCall(f, src, typehashes)}`)
      const u = userdoc.methods?.[sig]?.notice, d = devdoc.methods?.[sig]
      if (u) L.push(`- Notice: ${md(u)}`)
      if (d?.details) L.push(`- Dev: ${md(d.details)}`)
      for (const [p, t] of Object.entries(d?.params ?? {})) L.push(`- Param \`${p}\`: ${md(t)}`)
      for (const [r, t] of Object.entries(d?.returns ?? {})) L.push(`- Returns \`${r}\`: ${md(t)}`)
      const getterNote = devdoc.stateVariables?.[f.name]?.details ?? (!fnSource(src, f.name) ? trailing(src, 'var', f.name) : null)
      if (getterNote) L.push(`- Note: ${md(getterNote)}`)
      L.push('')
    }
  }

  if (structs.size) {
    L.push('### Structs', '')
    for (const [s, comps] of [...structs].sort(([a], [b]) => a.localeCompare(b)))
      L.push('```solidity', `struct ${s} { ${comps.map(c => `${shownType(c)} ${c.name};`).join(' ')} }`, '```', '')
  }

  const events = abi.filter(i => i.type === 'event').sort((a, b) => a.name.localeCompare(b.name))
  if (events.length) {
    L.push('### Events', '', '| Event | topic0 | Notes |', '|---|---|---|')
    for (const e of events) {
      const note = userdoc.events?.[sigOf(e)]?.notice ?? trailing(src, 'event', e.name) ?? ''
      L.push(`| \`${e.name}(${params(e.inputs, true)})\` | \`${toEventSelector(sigOf(e))}\` | ${md(note)} |`)
    }
    L.push('')
  }

  const errors = abi.filter(i => i.type === 'error').sort((a, b) => a.name.localeCompare(b.name))
  if (errors.length) {
    L.push('### Custom errors', '', '| Error | Selector | Notes |', '|---|---|---|')
    for (const e of errors) {
      const note = userdoc.errors?.[sigOf(e)]?.[0]?.notice ?? trailing(src, 'error', e.name) ?? (src.match(new RegExp(`\\berror\\s+${e.name}\\b`)) ? '' : 'inherited (OpenZeppelin)')
      L.push(`| \`${sigOf(e)}\` | \`${toFunctionSelector(sigOf(e))}\` | ${md(note)} |`)
    }
    L.push('')
  }
  return L.join('\n')
}

// ---------- relayer ----------

const ENV_DOCS = {
  RELAYER_PK: 'Private key of the gas-paying relayer account. Required.',
  RPC_URL: 'JSON-RPC endpoint.',
  CHAIN_ID: 'Chain id.',
  EXPLORER_URL: 'Block explorer base URL used for `explorerUrl`.',
  ALLOWED_VAULTS: 'Comma-separated vault addresses accepted even if not in `registry.vaults`.',
  REGISTRY_ADDRESS: 'PayeeBondRegistry address; falls back to `registry` in `app/src/deployments.json`.',
  RATE_PER_MIN: 'Requests allowed per minute, per client IP and per vault.',
  LOW_BALANCE: 'tQDAY balance under which `/health` reports `low: true`.',
  RECEIPT_WAIT_MS: 'How long `/execute` waits for a receipt before answering `status: "pending"`.',
  PORT: 'HTTP port.',
  OWNER_PK: 'Vault owner private key; signs the `GrantSession` intent.',
  AGENT_PK: 'Session-key private key the agent signs `SessionPay` with. `npm run grant` creates it in `agent/.env` if missing.',
  DEPLOYMENTS: 'Path to a deployments JSON to use instead of `app/src/deployments.json` (e.g. a local anvil file).',
  RELAYER_URL: 'Relayer base URL. Used when the signing account has no gas: the tx goes to `POST /execute`.',
  LLM_BASE_URL: 'OpenAI-compatible chat completions base URL.',
  LLM_MODEL: 'Model name sent to the LLM endpoint.',
  LLM_API_KEY: 'Optional bearer token for the LLM endpoint.',
  BENCH_PORT: 'Port of the local anvil node the benchmark starts.',
  BENCH_ONLY: 'Run only the named benchmark case(s).',
  BENCH_TAG: 'Write `results-<tag>.md/json` instead of `results.md/json`.',
  SESSION_PAYEES: 'Comma-separated registered payee names the session may pay instantly (resolved via `payeeByName`); any other payee waits for owner approval.',
}

// env var names (with literal defaults) referenced as env.X / process.env.X in the given files
function envVars(files) {
  const vars = new Map()
  for (const f of files) {
    const s = read(f)
    for (const m of s.matchAll(/\b(?:process\.)?env\.([A-Z][A-Z0-9_]*)(?:\s*\|\|\s*('[^']*'|"[^"]*"|\d[\d_]*))?/g)) {
      const v = vars.get(m[1]) ?? { files: new Set(), def: null }
      v.files.add(f.slice(ROOT.length + 1).replace(/\\/g, '/'))
      if (m[2] && !v.def) v.def = m[2].replace(/^['"]|['"]$/g, '')
      vars.set(m[1], v)
    }
  }
  return [...vars].sort(([a], [b]) => a.localeCompare(b))
}
const envTable = vars => ['| Variable | Default | Used in | Meaning |', '|---|---|---|---|',
  ...vars.map(([k, v]) => `| \`${k}\` | ${v.def ? `\`${v.def}\`` : '-'} | ${[...v.files].sort().map(f => `\`${f}\``).join(', ')} | ${ENV_DOCS[k] ?? 'See source.'} |`)].join('\n')

function relayerSection() {
  const server = read(join(ROOT, 'relayer', 'server.js'))
  const names = JSON.parse(server.match(/const NAMES = (\[[^\]]*\])/)[1].replace(/'/g, '"'))
  const raw = JSON.parse(read(join(ROOT, 'app', 'src', 'abi', 'HoldfastVault.json')))
  // same filter as relayer/server.js, over the same ABI file it loads
  const allowed = (raw.abi ?? raw).filter(f => f.type === 'function' && !['view', 'pure'].includes(f.stateMutability) && (names.includes(f.name) || /settings/i.test(f.name)))
    .sort((a, b) => sigOf(a).localeCompare(sigOf(b)))
  const limit = server.match(/RATE_PER_MIN \|\| (\d+)/)?.[1], port = server.match(/env\.PORT \|\| (\d+)/)?.[1]
  return `## Relayer HTTP API

Source: \`relayer/server.js\`. Start with \`cd relayer && npm start\` (listens on \`PORT\`, default ${port}).
A gas sponsor: it submits signed vault calls so users and agents need no native gas. It adds no authority:
every allowed vault function checks an owner, session-key or guardian signature itself.
Env files: \`relayer/.env\`, then the repo root \`.env\`; real environment variables win.
All responses are JSON with \`access-control-allow-origin: *\`; \`OPTIONS\` returns 204.

### \`POST /execute\`

Request body (max 100 kB):

\`\`\`json
{ "to": "0xVaultAddress", "data": "0x<calldata for an allowlisted vault function>" }
\`\`\`

Response 200:

\`\`\`json
{ "hash": "0x<tx hash>", "status": "confirmed", "explorerUrl": "<EXPLORER_URL>/tx/<hash>", "blockNumber": 123 }
\`\`\`

\`status\` is \`confirmed\`, \`reverted\` (mined but reverted; \`error\` holds the decoded custom error name, read by replaying the call at that block) or \`pending\` (no receipt within \`RECEIPT_WAIT_MS\`; poll \`GET /tx/:hash\`). \`blockNumber\` is present once mined.

**Idempotent.** The same \`{to, data}\` (key: keccak256 of lowercase \`to\` + \`data\`) within 10 minutes returns the first hash and its current status and sends nothing; simultaneous duplicates share one send. A request that fails before broadcast is not remembered.

**Retries.** Only network failures (fetch failed, connection reset/refused, timeouts, RPC HTTP 5xx/429) are retried: at most 3 attempts with 0.6 s then 1.2 s backoff. The transaction is signed locally, so its hash is known before broadcast; before each retry the relayer asks the node for that hash and never broadcasts twice. Reverts and validation errors are never retried.

Checks, in order:

| Status | \`error\` | When |
|---|---|---|
| 400 | \`bad JSON\` | the body is not JSON |
| 400 | \`bad to/data\` | \`to\` is not an address, or \`data\` is not hex of at least 4 bytes |
| 403 | \`function not allowed\` | the 4-byte selector is not in the allowlist below |
| 429 | \`too many requests, try again in a minute\` | more than ${limit} requests in the current one-minute window from this IP, or to this vault |
| 403 | \`not a Holdfast vault\` | \`to\` is not in \`ALLOWED_VAULTS\` and \`registry.vaults(to)\` is false |
| 413 | \`too large\` | body over 100 kB |
| 422 | custom error name, e.g. \`BadSignature\`, \`NonceUsed\`, \`TooEarly\` | gas estimation reverted: the call would fail, so nothing is sent |
| 503 | \`the network is not reachable right now, try again shortly\` | the RPC is unreachable after 3 attempts |
| 500 | RPC message | any other RPC failure, e.g. the relayer cannot pay for gas |

Transactions go out one at a time (nonce read inside the queue); each waits up to \`RECEIPT_WAIT_MS\` for its receipt.
Rate limits and the idempotency cache are kept in memory; they reset when the relayer restarts.

Allowlisted selectors (built at startup from \`app/src/abi/HoldfastVault.json\`: the names in \`NAMES\` plus any non-view function whose name contains "settings"):

| Function | Selector |
|---|---|
${allowed.map(f => `| \`${sigOf(f)}\` | \`${toFunctionSelector(sigOf(f))}\` |`).join('\n')}

### \`GET /health\`

\`\`\`json
{ "relayer": "0x<relayer address>", "rpc": true, "chainId": 44005, "balance": "0.42", "low": false, "registry": "0x<registry>", "selectors": ["0x...", "..."] }
\`\`\`

Always 200, also when the RPC is down (\`rpc: false\`, \`balance\` and \`low\` null), so a host's health check doesn't restart a working relayer. \`balance\` is the relayer's tQDAY; \`low\` is true under \`LOW_BALANCE\`.

### \`GET /tx/:hash\`

\`{ hash, status, explorerUrl, blockNumber?, error? }\` with the same statuses as \`/execute\`. 400 \`bad hash\` unless \`0x\` + 64 hex, 404 \`unknown transaction\`, 503 when the RPC is unreachable.

Any other method or path returns 404 \`{ "error": "not found" }\`.

### Relayer environment

${envTable(envVars([join(ROOT, 'relayer', 'server.js')]))}
`
}

// ---------- agent ----------

const SCRIPT_DOCS = {
  start: 'Process every `inbox/*.txt` invoice: the LLM extracts payee, address and amount; the agent signs `SessionPay` and calls `executeSession` (directly, or via the relayer when the key has no gas). Waits until the session start time first. Appends results to `out/log.jsonl`.',
  'dry-run': 'Same as `start` but only runs the LLM extraction; no chain calls, nothing logged.',
  grant: 'Owner signs `GrantSession` for the agent key and submits `grantSession`. Needs `OWNER_PK`; creates `AGENT_PK` in `agent/.env` if missing.',
  register: "Registers the agent in the ERC-8004 Identity Registry (agent key = owner = agentWallet) and writes `out/identity.json`. `npm run register -- --dry-run` only simulates.",
  test: 'Unit tests for the LLM output parser and validator.',
  bench: 'End-to-end benchmark against a local anvil chain and the configured LLM.',
}

function agentSection() {
  const dir = join(ROOT, 'agent')
  const scripts = JSON.parse(read(join(dir, 'package.json'))).scripts ?? {}
  const files = readdirSync(dir).filter(f => f.endsWith('.mjs') && !f.endsWith('.test.mjs')).sort().map(f => join(dir, f))
  return `## Agent CLI

Source: \`agent/\`. Run from \`agent/\` with \`npm run <script>\`. Env files: \`agent/.env\`, then the repo root \`.env\`; real environment variables win.
Addresses come from \`app/src/deployments.json\` (or \`DEPLOYMENTS\`); ABIs are read at runtime from \`app/src/abi/\`.
EIP-712 domain used for signing: \`{ name: "Holdfast", version: "1", chainId, verifyingContract: vault }\`.

| Script | Command | What it does |
|---|---|---|
${Object.entries(scripts).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `| \`npm run ${k}\` | \`${v}\` | ${SCRIPT_DOCS[k] ?? 'See source.'} |`).join('\n')}

### Agent environment

${envTable(envVars(files))}
`
}

// ---------- write ----------

const doc = [
  '# Holdfast API reference', '',
  '<!-- Generated by scripts/gen-api.mjs from contract ABIs, NatSpec and sources. Do not edit by hand; re-run the script. -->', '',
  'Contents: ' + [...CONTRACT_NAMES, 'Relayer HTTP API', 'Agent CLI'].map(n => `[${n}](#${n.toLowerCase().replace(/ /g, '-')})`).join(' · '), '',
  'Selectors are the first 4 bytes of `keccak256(signature)`; event `topic0` is the full hash. "Who may call" is derived from each function body (modifiers, `_auth`, `_guardian`, `msg.sender` checks).', '',
  ...CONTRACT_NAMES.map(contractSection),
  relayerSection(),
  agentSection(),
].join('\n').replace(/\n{3,}/g, '\n\n')

mkdirSync(join(ROOT, 'docs'), { recursive: true })
writeFileSync(join(ROOT, 'docs', 'api.md'), doc)
console.log(`wrote docs/api.md (${doc.split('\n').length} lines)`)
