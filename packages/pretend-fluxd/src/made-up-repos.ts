import type { BoxRepo } from '@flux/protocol';

import { network } from './network.ts';

const { harbour, workshop } = network;

const remote = (name: string, branch = 'main', folder = name.split('/').at(-1)): BoxRepo => ({
  repo: { remote: `example.invalid/${name}` },
  folder: `/home/you/${folder ?? ''}`,
  branch,
});

// The repos of each made-up box: two of one name, one without a remote, and one whose worktree cannot
// be made at the first try.
const all: ReadonlyMap<string, readonly BoxRepo[]> = new Map([
  [
    harbour,
    [
      remote('team/lantern'),
      remote('team/fieldnotes'),
      remote('friends/lantern', 'trunk', 'other/lantern'),
      { repo: { box: harbour, folder: '/home/you/scratch' }, folder: '/home/you/scratch' },
      remote('team/paper-boats'),
    ],
  ],
  [workshop, [remote('team/lantern')]],
]);

export const madeUpRepos: { on: (box: string) => readonly BoxRepo[]; fails: string } = {
  on: (box) => all.get(box) ?? [],
  fails: 'example.invalid/team/paper-boats',
};
