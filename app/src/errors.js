// Plain-language text for every way an action can fail. Each contract error gets one sentence saying what happened
// and what to do next. errors.test.mjs fails if a custom error in app/src/abi/*.json has no entry here.
export const MESSAGES = {
  // HoldfastVault
  BadGuardianSig: "The guardian key on this phone isn't the one the account trusts. Restore the guardian backup code, then try again.",
  BadParams: "Something in this request isn't allowed, so nothing was changed. Check the details and try again.",
  BadRecovery: "That recovery code doesn't match this account. Nothing was changed. Check the code and try again.",
  BadSignature: "The signing key on this phone doesn't control this account. Nothing was sent. Use the right key, then try again.",
  DuplicateInvoice: 'This bill was already paid or is waiting. Nothing was sent again. Check the waiting list and history before paying it.',
  Expired: 'This request waited too long and expired. Nothing was sent. Tap the button again to make a fresh one.',
  Frozen: 'The account is frozen, so no money can go out. Nothing was sent. Ask your guardian to approve unfreezing.',
  Insufficient: "There isn't enough money in the account for this. Nothing was sent. Add money or send a smaller amount.",
  InvalidShortString: 'Something in this request is too long. Nothing was sent. Shorten the name or note, then try again.',
  NeedsApproval: 'This assistant payment needs your OK first. Nothing was sent yet. Approve it on the Owner screen.',
  NoGuardian: 'No guardian is set up yet, so nothing was changed. Set up a guardian on the Owner screen first.',
  NoSession: "This assistant isn't allowed to pay. Nothing was sent. Let it pay bills on the Owner screen first.",
  NonceUsed: 'This was already sent once, so it was not sent again. Check the history to see the first one.',
  NotFrozen: "The account isn't frozen, so there is nothing to do here. Nothing was changed.",
  NotHeld: "That payment isn't waiting any more. It may already have gone out or been cancelled. Nothing was changed.",
  OverBudget: "This is more than the assistant has left to spend. Nothing was sent. Raise its limit on the Owner screen, or pay a smaller amount.",
  ReentrancyGuardReentrantCall: 'The account refused a repeated call. Nothing was sent. Please try again.',
  SafeERC20FailedOperation: 'The money could not be moved. Nothing was sent. Please try again later.',
  SessionCancelled: 'Your guardian stopped this assistant. Nothing was sent. Set it up again on the Owner screen if you still want it.',
  SessionExpired: "The assistant's time ran out. Nothing was sent. Set it up again on the Owner screen.",
  StringTooLong: 'Something in this request is too long. Nothing was sent. Shorten the name or note, then try again.',
  TooEarly: "It's too early for this. Nothing was changed. Wait until the waiting time is over, then try again.",
  // HoldfastFactory
  NotOwner: 'Only the owner can do this. Nothing was changed. Use the phone that holds the owner key.',
  // MockTUSD8 (ERC-20)
  ERC20InsufficientAllowance: "The account wasn't allowed to take that much. Nothing was sent. Please try again.",
  ERC20InsufficientBalance: "There isn't enough money for this. Nothing was sent. Add money or use a smaller amount.",
  ERC20InvalidApprover: "That account number can't be used here. Nothing was sent. Check it and try again.",
  ERC20InvalidReceiver: "That account number can't receive money. Nothing was sent. Check it and try again.",
  ERC20InvalidSender: "That account number can't send money. Nothing was sent. Check it and try again.",
  ERC20InvalidSpender: "That account number can't be used here. Nothing was sent. Check it and try again.",
  // PayeeBondRegistry
  AlreadyRegistered: 'This account is already a verified payee. Nothing was changed, and there is nothing more to do.',
  BadAddress: "That new account number can't be used. Nothing was changed. Pick a different one.",
  BadAmount: "That amount isn't allowed. Nothing was changed. Check it and try again.",
  BadName: "That name has characters that aren't allowed. Nothing was registered. Use plain letters and numbers.",
  EmptyName: 'The name is empty. Nothing was registered. Type a name and try again.',
  NameTaken: 'That name is taken by a verified payee, or looks too much like one. Nothing was registered. Pick a clearly different name.',
  NoRotation: 'There is no account change waiting. Nothing was changed.',
  NotAgentWallet: "Only the payee's own assistant wallet can do this. Nothing was changed. Send it from that wallet.",
  NotArbiter: 'Only the arbiter can do this. Nothing was changed. Ask the arbiter to look at it.',
  NotPayee: 'Only a verified payee can do this, from its own account. Nothing was changed. Register first, or send it from that account.',
  NotVault: 'Only a Holdfast account can do this. Nothing was changed. Pay through a Holdfast account instead.',
  OwnableInvalidOwner: "That account number can't be the owner. Nothing was changed. Pick a different one.",
  OwnableUnauthorizedAccount: 'Only the registry owner can do this. Nothing was changed. Ask whoever runs the registry.',
  Unbonding: 'This payee is leaving the list, so it cannot do this any more. Nothing was changed.',
}

// Not from a contract: the payment service (relayer) and the connection.
export const OTHER = {
  offline: "We couldn't reach the network. Check your internet, then tap Try again. It can't be paid twice.",
  paused: 'Payments are paused, nothing has been sent. Please try again in a few minutes.',
  busy: 'Too many tries in a short time. Nothing more was sent. Wait a minute, then tap Try again.',
  forbidden: "The payment service won't send this for this account. Nothing was sent.",
  badRequest: "The payment service couldn't read this request. Nothing was sent. Please try again.",
  serviceError: "The payment service had a problem. Tap Try again. It can't be paid twice.",
  refused: 'The network refused this. No money moved.',
  stillWaiting: "Still waiting for the network. Tap Check again in a moment. It can't be paid twice.",
  noGas: "The network fee couldn't be paid, so nothing was sent. The fee wallet needs topping up. Please try again later.",
  rejected: 'You said no in your wallet, so nothing was sent. Tap the button again if you meant to go ahead.',
  wrongChain: 'Your wallet is on a different network, so nothing was sent. Switch it to the Holdfast network, then try again.',
  nonce: 'Another send from this account got there first, so this one was not sent. Wait a moment, then try again.',
  unknown: 'The network refused this, so no money moved. Please try again. If it keeps happening, ask for help.',
}

const chain = e => { const out = []; for (let c = e, i = 0; c && i < 10; c = c.cause, i++) out.push(c); return out }
const texts = e => chain(e).flatMap(c => [c.shortMessage, c.message, c.details]).filter(x => typeof x === 'string')

// The contract error's name, from a viem error (data.errorName), a 4-byte selector (`selectors`: '0x12345678' -> name)
// or a relayer error string that names it. null when there is none.
export function errorName(e, selectors = {}) {
  for (const c of chain(e)) {
    const n = c.data?.errorName || c.errorName
    if (typeof n === 'string' && n !== 'Error' && n !== 'Panic') return n
    if (typeof c.signature === 'string' && selectors[c.signature]) return selectors[c.signature]
  }
  for (const t of texts(e)) {
    const n = Object.keys(MESSAGES).find(k => new RegExp(`\\b${k}\\b`).test(t))
    if (n) return n
    for (const [h] of t.matchAll(/0x[0-9a-fA-F]{8}(?![0-9a-fA-F])/g)) if (selectors[h.toLowerCase()]) return selectors[h.toLowerCase()]
  }
  return null
}

const offline = e => chain(e).some(c => ['TypeError', 'AbortError', 'TimeoutError', 'HttpRequestError', 'WaitForTransactionReceiptTimeoutError'].includes(c.name)
  || /failed to fetch|network ?error|fetch failed|load failed/i.test(c.message || ''))

const has = (e, names, re) => chain(e).some(c => names.includes(c.name)) || texts(e).some(t => re.test(t))

// Could it still have gone through, or be fixed by repeating the same signed message? Then the screen offers
// Try again / Check again instead of a final "refused".
export const unsure = (e, selectors) => !errorName(e, selectors) && (e?.status === 429 || e?.status >= 500 || offline(e))

// One plain sentence plus the next step, for anything an action can throw.
export function explain(e, selectors) {
  const n = errorName(e, selectors)
  if (n) return MESSAGES[n] || `${OTHER.unknown} (${n})`
  if (e?.status === 503) return OTHER.paused
  if (e?.status === 429) return OTHER.busy
  if (e?.status === 403) return OTHER.forbidden
  if (e?.status === 400) return OTHER.badRequest
  if (e?.status >= 500) return OTHER.serviceError
  if (offline(e)) return OTHER.offline
  if (has(e, ['UserRejectedRequestError'], /user (rejected|denied)/i) || chain(e).some(c => c.code === 4001)) return OTHER.rejected
  if (has(e, ['ChainMismatchError', 'ChainNotFoundError'], /chain mismatch|wrong (chain|network)|does not match the target chain/i)) return OTHER.wrongChain
  if (has(e, ['InsufficientFundsError'], /insufficient funds|out of gas money/i)) return OTHER.noGas
  if (has(e, ['NonceTooLowError', 'NonceTooHighError'], /nonce too (low|high)|replacement transaction underpriced/i)) return OTHER.nonce
  if (e?.reverted || e?.status === 422) return OTHER.refused // 422: the relayer's dry run reverted
  // our own plain messages (e.g. "That recovery code doesn't match this account.") pass through; library errors don't
  const raw = e?.shortMessage || e?.message || String(e)
  return e?.shortMessage ? `That didn't go through. Nothing was sent. (${raw})` : raw
}
