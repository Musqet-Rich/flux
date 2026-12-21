import type { FileStatus, FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { LocalCommit } from '../create-git-service.ts';
import type { SessionRecord } from '../create-session-store.ts';
import type { PrState } from '../pr-poller-parse.ts';
import type { PrRef } from '../pr-poller-ref.ts';
import type { MergedSources } from './merged-worktree.ts';
import { mergedWorktree } from './merged-worktree.ts';

// When a plain archive may take the worktree (ADR 0063 slice 32): every PR the session published
// merged, nothing uncommitted, and HEAD a merged head or held by a remote. Anything else, or
// anything unknown, keeps it.

const record = { session: 's', worktree: '/w/s' } as SessionRecord;

const published = (n: number): FluxEvent => ({
  session: 's',
  seq: n,
  ts: '2026-12-01T00:00:00.000Z',
  type: 'pr.published',
  payload: {
    provider: 'github',
    url: 'u',
    repo: 'o/r',
    identifier: String(n),
    action: 'created',
  },
});

const pr = (n: number, state: string, headSha = `head${n}`) =>
  ({ repo: 'o/r', number: n, state, headSha }) as PrState;

const find = (list: PrState[], ref: PrRef) => list.find((p) => p.number === ref.number);

interface Shape {
  prs?: PrState[];
  known?: PrState[];
  files?: FileStatus[];
  head?: string;
  unpushed?: LocalCommit[];
  fail?: boolean;
}

const sources = (shape: Shape): MergedSources => {
  const prs = shape.prs ?? [];
  const known = shape.known ?? [];
  const numbers = [...prs, ...known].map((p) => p.number);
  return {
    log: { prHistory: () => numbers.map((n) => published(n)) },
    state: (ref) => find(prs, ref),
    known: (ref) => {
      const state = find(known, ref);
      return state === undefined ? undefined : { state, at: '2026-12-01T00:00:00.000Z' };
    },
    git: {
      status: () =>
        shape.fail === true ? Promise.reject(new Error('git')) : Promise.resolve(shape.files ?? []),
      revParse: () => Promise.resolve(shape.head ?? 'elsewhere'),
      unpushed: () => Promise.resolve({ detached: false, commits: shape.unpushed ?? [] }),
    },
  };
};

const commit = { sha: 'c1', subject: 'local', possiblyMerged: false };

test('a session whose one PR merged, clean and pushed, is merged', async () => {
  expect(await mergedWorktree.isMerged(sources({ prs: [pr(1, 'MERGED')] }), record)).toBe(true);
});

test('HEAD at a merged head counts even with commits no remote holds (a squash, the branch gone)', async () => {
  const shape = { prs: [pr(1, 'MERGED')], head: 'head1', unpushed: [commit] };
  expect(await mergedWorktree.isMerged(sources(shape), record)).toBe(true);
});

test('commits past the merged head that no remote holds keep it', async () => {
  const shape = { prs: [pr(1, 'MERGED')], unpushed: [commit] };
  expect(await mergedWorktree.isMerged(sources(shape), record)).toBe(false);
});

test('an uncommitted or untracked file keeps it', async () => {
  const files: FileStatus[] = [{ path: 'new.txt', status: '?' }];
  expect(await mergedWorktree.isMerged(sources({ prs: [pr(1, 'MERGED')], files }), record)).toBe(
    false,
  );
});

test('no PR, an open one, a closed one or one never read keeps it', async () => {
  expect(await mergedWorktree.isMerged(sources({}), record)).toBe(false);
  const open = { prs: [pr(1, 'MERGED'), pr(2, 'OPEN')] };
  expect(await mergedWorktree.isMerged(sources(open), record)).toBe(false);
  expect(await mergedWorktree.isMerged(sources({ prs: [pr(1, 'CLOSED')] }), record)).toBe(false);
  const unread: MergedSources = { ...sources({}), log: { prHistory: () => [published(3)] } };
  expect(await mergedWorktree.isMerged(unread, record)).toBe(false);
});

test('a PR only the last sighting read as merged counts', async () => {
  expect(await mergedWorktree.isMerged(sources({ known: [pr(1, 'MERGED')] }), record)).toBe(true);
});

test('a failed git call keeps it', async () => {
  const shape = { prs: [pr(1, 'MERGED')], fail: true };
  expect(await mergedWorktree.isMerged(sources(shape), record)).toBe(false);
});
