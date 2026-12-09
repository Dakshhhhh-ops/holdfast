// What an owner needs to know about one payee, worked out only from registry fields read on chain.
// p: payeeInfo() result plus unbondAt (seconds). fmt: amount formatter. rotating: a pending account move exists.
export function trust(p, fmt, rotating = false) {
  const warn = []
  if (rotating) warn.push('This payee asked to move to a new account. If you did not expect that, call them on a number you already have before you pay.')
  if (!p.registered) return { instant: false, badge: 'Not verified', head: 'Payments to this account wait so you can undo.', warn }
  if (p.custodial) {
    warn.push('This is an exchange account. Money sent there is hard to trace, so it never gets the instant lane.')
    return { instant: false, badge: 'Exchange account: always waits', head: 'Every payment waits so you can undo.', warn }
  }
  if (p.unbonding) {
    warn.push(p.unbondAt ? `This payee is taking its bond back. The bond stays locked until ${new Date(p.unbondAt * 1000).toLocaleDateString()}.` : 'This payee is taking its bond back.')
    return { instant: false, badge: 'Leaving: always waits', head: 'Every payment waits so you can undo.', warn }
  }
  if (!p.capacity) return { instant: false, badge: 'Verified · instant', head: 'Instant room is used up right now. Payments wait so you can undo.', warn }
  return { instant: true, badge: 'Verified · instant', head: `Paid instantly up to ${fmt(p.capacity)} right now. More than that waits so you can undo.`, warn }
}
