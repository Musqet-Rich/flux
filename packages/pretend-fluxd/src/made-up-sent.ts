import type { SentFile } from '@flux/protocol';

import type { MadeUpFile } from './made-up-files.ts';
import { madeUpFiles } from './made-up-files.ts';

export interface MadeUpSent {
  file: Omit<SentFile, 'turn'>;
  // Missing if the box lost it since.
  content?: Uint8Array | undefined;
}

const as = (at: number, path: string, note?: string): MadeUpSent => {
  const found = madeUpFiles.repo.find((one) => one.path === path);
  const { size = 0, content }: Partial<MadeUpFile> = found ?? {};
  const name = path.split('/').at(-1) ?? path;
  return { file: { id: `made-up-sent-${String(at)}`, name, size, note }, content };
};

// What the agent of a made-up session has given the person, the oldest first: a file of each kind
// that is shown in a way of its own, and one that is gone.
export const madeUpSent: readonly MadeUpSent[] = [
  as(1, 'odd/gone.txt'),
  as(2, 'odd/program.bin', 'For the box in the attic'),
  as(3, 'docs/report.html'),
  as(4, 'docs/drawing.svg'),
  as(5, 'docs/totals.png', 'How long each step took, before and after'),
  as(6, 'odd/long.log'),
  as(7, 'README.md', 'What I found, and what I would do first'),
];
