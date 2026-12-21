import type { FileStatus } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { SessionRecord } from '../create-session-store.ts';
import { prCache } from '../pr-cache.ts';
import { prPollerBaseline } from '../pr-poller-baseline.ts';
import type { PrState } from '../pr-poller-parse.ts';
import type { PrRef } from '../pr-poller-ref.ts';
import { unfinishedWork } from './unfinished-work.ts';

// What refuses a fresh send (ADR 0063 § 13.4), read from a real PR cache: uncommitted changes, and
// each PR the Builder published that is still open. A PR it only asked about, or one closed or
// merged, never counts.

const record = { session: 'b1', worktree: '/w/b1' } as SessionRecord;
const ref = (number: number): PrRef => ({ owner: 'o', name: 'n', number });
const stateOf = (number: number, state: string) => ({ number, state }) as PrState;

const setup = (files: number) => {
  const prs = prCache({ put: () => {}, drop: () => {} });
  const status = (): Promise<FileStatus[]> =>
    Promise.resolve(
      Array.from({ length: files }, (_, i): FileStatus => ({ path: `f${String(i)}`, status: 'M' })),
    );
  const causes = () => unfinishedWork.causes({ git: { status }, prs }, record);
  return { prs, causes };
};

test('a clean worktree with no PR of its own refuses nothing', async () => {
  const { causes } = setup(0);
  await expect(causes()).resolves.toEqual([]);
});

test('uncommitted changes are named with their count', async () => {
  await expect(setup(1).causes()).resolves.toEqual(['its worktree has 1 uncommitted change']);
  await expect(setup(3).causes()).resolves.toEqual(['its worktree has 3 uncommitted changes']);
});

test('an open PR it published is named; one it only asked about is not', async () => {
  const { prs, causes } = setup(0);
  prs.watch('b1', ref(1), prPollerBaseline.empty());
  prs.put(ref(1), stateOf(1, 'OPEN'));
  prs.watch('b1', ref(2), prPollerBaseline.empty(), '2026-12-21T00:00:00Z');
  prs.put(ref(2), stateOf(2, 'OPEN'));
  // Another session's PR is not this one's work.
  prs.watch('b2', ref(3), prPollerBaseline.empty());
  await expect(causes()).resolves.toEqual(['it published 1 open PR: o/n#1']);
});

test('a PR the poller has not read yet counts as open; a merged or closed one does not', async () => {
  const { prs, causes } = setup(2);
  prs.watch('b1', ref(4), prPollerBaseline.empty());
  prs.watch('b1', ref(5), prPollerBaseline.empty());
  prs.put(ref(5), stateOf(5, 'MERGED'));
  prs.watch('b1', ref(6), prPollerBaseline.empty());
  prs.put(ref(6), stateOf(6, 'CLOSED'));
  await expect(causes()).resolves.toEqual([
    'its worktree has 2 uncommitted changes',
    'it published 1 open PR: o/n#4',
  ]);
});
