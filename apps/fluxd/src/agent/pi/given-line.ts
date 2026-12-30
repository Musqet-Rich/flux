// What Flux writes down of the messages of one session, as Pi has no ids for them. `at` is the time
// that Pi gives a message, the same in what it says and in its history.
export type GivenLine =
  // About to be sent.
  | { readonly line: 'given'; readonly id: string; readonly hash: string }
  // Pi said that it reads this one, and with what words: it can have made more of them.
  | { readonly line: 'read'; readonly id: string; readonly hash: string; readonly at: number }
  // Read by Pi, and not from Flux, as an extension of the person can send one too.
  | { readonly line: 'other'; readonly hash: string; readonly at: number }
  | { readonly line: 'dropped'; readonly id: string }
  // Over without ever being in the history: a command of an extension, or one that Pi refused.
  | { readonly line: 'done'; readonly id: string }
  // What Pi itself chose when the session began.
  | { readonly line: 'own'; readonly model: string; readonly effort: string };
