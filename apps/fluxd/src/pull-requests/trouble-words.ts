import type { PullRequestTrouble } from '@flux/protocol';

// Why GitHub says nothing of a pull request, as a part of a sentence.
export const troubleWords = {
  no_program: 'this box does not have `gh`, which Flux asks GitHub with',
  signed_out: '`gh` is not signed in on this box',
  refused: 'GitHub does not show it to the sign-in of this box, or it is not there',
  no_answer: 'GitHub gives no answer',
} satisfies Readonly<Record<PullRequestTrouble, string>>;
