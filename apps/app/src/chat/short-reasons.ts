// Why a session waits, by code, in a few words: for a row of the list and the title of a screen. In
// full it is said by `why-waits.ts`.
export const shortReasons: ReadonlyMap<string, string> = new Map([
  ['question', 'Has a question for you'],
  ['failed', 'Its last turn failed'],
  ['cut', 'Its work was cut off'],
  ['worktree_failed', 'Its worktree could not be made'],
  ['held', 'Messages wait for you to send them'],
  ['away', 'Its box was away, and it asks whether to go on'],
  ['context_full', 'Its context is full'],
  ['sign_in', 'Found another sign-in and needs your answer'],
  ['other_account', 'Its box is signed in to another account'],
  ['no_answer', 'Claude Code does not say which account it uses'],
  ['service', 'The service cannot be reached'],
  ['no_account', 'No account can be used now'],
  ['no_agent', 'Its box has nothing that can run its agent'],
  ['unusable_agent', 'Claude Code on its box cannot be used'],
]);
