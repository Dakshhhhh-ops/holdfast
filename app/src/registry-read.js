import { readReg, payeeInfo } from './lib'

// payeeInfo plus the unbond date, which payeeInfo folds into a yes/no.
export async function payeeDetail(address) {
  const [info, p] = await Promise.all([payeeInfo(address), readReg('payeeOf', [address])])
  return { ...info, unbondAt: p ? Number(p.unbondAt) : 0 }
}

let win
// The trailing window instant payments count in, as words ("30 days" on the testnet deploy). Retries after a failed read.
export const windowLabel = () => (win ??= readReg('window').then(s => {
  const sec = Number(s), [n, unit] = sec >= 86400 ? [sec / 86400, 'day'] : sec >= 3600 ? [sec / 3600, 'hour'] : [sec / 60, 'minute']
  const r = Math.round(n)
  return `${r} ${unit}${r === 1 ? '' : 's'}`
}).catch(e => { win = null; throw e }))

// The registry's own name key (normalize is a pure view), so the screen shows its real answer, not a copy.
export const nameKey = name => readReg('normalize', [name])
