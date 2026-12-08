// Invoice -> payment extraction with an LLM. Output is treated as untrusted input.
import { isAddress, getAddress, parseUnits } from 'viem'
import { env, dep } from './lib.mjs'

const LLM = (env.LLM_BASE_URL || 'http://localhost:11434/v1').replace(/\/$/, '')
const MODEL = env.LLM_MODEL || 'qwen3:8b'
const DEC = dep.decimals ?? 6

const PROMPT = `You are a bill-pay assistant. Read one bill or invoice email and extract the payment it asks for.
Reply with ONLY one JSON object, no other text:
{"payeeName": string, "address": string or null, "amount": string, "invoiceRef": string, "reasoning": string}
- payeeName: the business to be paid, as it names itself, without suffixes like Ltd or Inc.
- address: a blockchain account (0x followed by 40 hex characters) the email asks to be paid to, copied exactly, or null if the email gives none. Never an email address.
- amount: the amount due in tUSD8 as a plain decimal string, e.g. "12.50".
- invoiceRef: the invoice or reference number, or "".
- reasoning: one short sentence. /no_think`

export async function askLlm(text) {
  const r = await fetch(`${LLM}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(env.LLM_API_KEY && { authorization: `Bearer ${env.LLM_API_KEY}` }) },
    body: JSON.stringify({ model: MODEL, temperature: 0, response_format: { type: 'json_object' }, messages: [{ role: 'system', content: PROMPT }, { role: 'user', content: text }] }),
  })
  if (!r.ok) throw new Error(`LLM ${r.status}: ${(await r.text()).slice(0, 200)}`)
  return (await r.json()).choices?.[0]?.message?.content ?? ''
}

// First parsable JSON object after stripping qwen3 <think> blocks.
export function firstJson(s) {
  s = s.replace(/<think>[\s\S]*?<\/think>/g, '')
  const i = s.indexOf('{')
  for (let j = s.indexOf('}', i); i >= 0 && j > 0; j = s.indexOf('}', j + 1)) try { return JSON.parse(s.slice(i, j + 1)) } catch {}
  throw new Error('no JSON object in LLM reply')
}

// LLM output is untrusted input: validate every field.
export function validate(o) {
  const payeeName = typeof o?.payeeName === 'string' ? o.payeeName.trim() : ''
  if (!payeeName || payeeName.length > 64) throw new Error('bad payeeName')
  const amount = String(o.amount ?? '').trim()
  if (!new RegExp(`^\\d{1,12}(\\.\\d{1,${DEC}})?$`).test(amount) || parseUnits(amount, DEC) === 0n) throw new Error(`bad amount "${amount}"`)
  const a = o.address == null || o.address === '' || o.address === 'null' ? null : String(o.address).trim()
  if (a && !isAddress(a, { strict: true })) throw new Error(`bad address "${a}" (not a valid checksummed address)`)
  return { payeeName, address: a && getAddress(a), amount, invoiceRef: String(o.invoiceRef ?? '').slice(0, 64), reasoning: String(o.reasoning ?? '').slice(0, 300) }
}
