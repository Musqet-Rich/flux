import type { Requests } from '@flux/protocol';

import { reasonOf } from '../chat/reason-of.ts';

// What the box of a session says of removing its worktree.
export type WorktreeLook =
  | { state: 'looking' }
  // By the code of the answer.
  | { state: 'failed'; code: string | undefined }
  | { state: 'stays'; why: string }
  | ({ state: 'free' } & Pick<Requests['worktree.look']['result'], 'ignored' | 'count'>);

const reasons: ReadonlyMap<string, string> = new Map([
  ['away', 'Its box is asleep or cannot be reached. Try again when it is awake.'],
  ['unsupported', 'Flux on its box is too old to remove a worktree. Update it there first.'],
  ['not_found', 'This session is not on its box any more.'],
]);

export const lookText = (look: WorktreeLook): string => {
  switch (look.state) {
    case 'looking':
      return 'Its box is looking at it.';
    case 'failed':
      return (
        reasons.get(look.code ?? '') ?? `Its box could not look at it: ${reasonOf(look.code)}.`
      );
    case 'stays':
      return `It has to stay. ${look.why}`;
    case 'free':
      return 'The work in it is safe elsewhere, so it can go.';
    default:
      return look satisfies never;
  }
};
