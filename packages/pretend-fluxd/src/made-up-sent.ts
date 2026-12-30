import type { SentFile } from '@flux/protocol';

import { madeUpShared } from './made-up-shared.ts';

type Sent = Omit<SentFile, 'turn'>;

const as = (at: number, name: string, more: Partial<Sent> = {}): Sent => {
  const size = madeUpShared.find(({ path }) => path === name)?.size ?? 12;
  const id = `made-up-sent-${String(at)}`;
  return { id, name, path: name, version: 'made-up', size, ...more };
};

// What the agent of a made-up session has given the person, the oldest first: a file of each kind
// that is shown in a way of its own, one from before there was a shared folder, one that somebody has
// deleted there, and one that was changed.
export const madeUpSent: readonly Sent[] = [
  as(0, 'before.txt', { path: undefined, version: undefined }),
  as(1, 'gone.txt'),
  as(2, 'program.bin', { note: 'For the box in the attic' }),
  as(3, 'report.html'),
  as(4, 'drawing.svg', { version: 'made-up-before' }),
  as(5, 'totals.png', { note: 'How long each step took, before and after' }),
  as(6, 'long.log'),
  as(7, 'README.md', { note: 'What I found, and what I would do first' }),
];
