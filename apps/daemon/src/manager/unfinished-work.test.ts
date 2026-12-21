import type { FileStatus, FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { SessionRecord } from '../create-session-store.ts';
import type { PrSighting } from '../pr-known.ts';
import type { PrState } from '../pr-poller-parse.ts';
import type { PrRef } from '../pr-poller-ref.ts';
import { prPollerRef } from '../pr-poller-ref.ts';
import { unfinishedWork } from './unfinished-work.ts';

// What refuses a fresh send (ADR 0063 § 13.4): uncommitted changes, and each PR the Builder
// published (a `pr.published` in its own log, kept through an archive) that is still open by the
// poller's read. One the poller does not watch is done when GitHub last said so or its log was
// told so, else unconfirmed and asked about. A PR it only asked about has no `pr.published` and
// never counts. The worktree is this directory, so it is on disk.

const record = { session: 'b1', worktree: import.meta.dirname } as SessionRecord;

const event = (type: string, payload: object): FluxEvent => ({
  session: 'b1',
  seq: 1,
  ts: '2026-12-21T00:00:00Z',
  type,
  payload,
});
const published = (n: number): FluxEvent =>
  event('pr.published', {
    provider: 'github',
    url: `https://github.com/o/n/pull/${String(n)}`,
    repo: 'o/n',
    identifier: String(n),
    action: 'created',
  });
const merged = (n: number): FluxEvent =>
  event('pr.changed', { repo: 'o/n', number: n, url: 'u', change: 'merged', headSha: 'h' });

const stateOf = (state: string) => ({ state }) as PrState;

interface Setup {
  files?: number;
  events?: FluxEvent[];
  polled?: Record<number, string>;
  known?: Record<number, PrSighting>;
  worktree?: string;
  // The record's own fields, over a live session's.
  as?: Partial<SessionRecord>;
}

const causes = (
  { files = 0, events = [], polled = {}, known = {}, worktree, as = {} }: Setup,
  watched: number[] = [],
) =>
  unfinishedWork.causes(
    {
      git: {
        status: () =>
          Promise.resolve(
            Array.from({ length: files }, (_, i): FileStatus => ({
              path: `f${String(i)}`,
              status: 'M',
            })),
          ),
      },
      log: { prHistory: () => events },
      state: (ref: PrRef) =>
        polled[ref.number] === undefined ? undefined : stateOf(polled[ref.number] ?? ''),
      known: (ref: PrRef) => known[ref.number],
      watch: (ref: PrRef) => {
        watched.push(ref.number);
      },
    },
    { ...record, archived: false, ...(worktree === undefined ? {} : { worktree }), ...as },
  );

test('a clean worktree with no PR of its own refuses nothing', async () => {
  await expect(causes({})).resolves.toEqual([]);
});

test('uncommitted changes are named with their count', async () => {
  await expect(causes({ files: 1 })).resolves.toEqual(['its worktree has 1 uncommitted change']);
  await expect(causes({ files: 3 })).resolves.toEqual(['its worktree has 3 uncommitted changes']);
});

test('a watched PR open by the poller’s read is named', async () => {
  const watched: number[] = [];
  const events = [published(1), published(1)];
  await expect(causes({ events, polled: { 1: 'OPEN' } }, watched)).resolves.toEqual([
    'it published 1 open PR: o/n#1',
  ]);
  expect(watched).toEqual([]);
});

test('an unwatched PR last read open may have merged since: unconfirmed, and asked about', async () => {
  const watched: number[] = [];
  const events = [published(2), published(8)];
  // Read open before its Builder was archived; never read at all (older than the poller).
  const known = { 2: { state: stateOf('OPEN'), at: 't' } };
  await expect(causes({ events, known }, watched)).resolves.toEqual([
    'it published 2 PRs not yet confirmed merged or closed: o/n#2, o/n#8 (being read now: send with fresh again in a minute)',
  ]);
  expect(watched).toEqual([2, 8]);
});

test('a merged, closed or gone PR does not count, by the poller, GitHub’s last word or its log; a refused one is named', async () => {
  const watched: number[] = [];
  const events = [published(3), published(4), published(5), published(6), published(7), merged(7)];
  const known = {
    4: { state: stateOf('CLOSED'), at: 't' },
    5: { state: null, at: 't' },
    // GitHub refused to say (SSO): not known gone, and no poll will tell.
    6: { state: null, at: 't', refused: 'FORBIDDEN' },
    7: { state: null, at: 't', refused: 'FORBIDDEN' },
  };
  await expect(
    causes({ files: 2, events, polled: { 3: 'MERGED' }, known }, watched),
  ).resolves.toEqual([
    'its worktree has 2 uncommitted changes',
    'it published 1 PR GitHub will not show this box, so not confirmed merged or closed: o/n#6',
  ]);
  expect(watched).toEqual([]);
});

test('a worktree gone from disk is refused as the unarchive refuses it', async () => {
  await expect(causes({ worktree: '/nonexistent/flux-worktree' })).rejects.toMatchObject({
    code: 'not_found',
  });
});

test('an archived worktree removed with its merged work holds nothing: its PRs still count', async () => {
  const gone = { worktree: '/nonexistent/flux-worktree', events: [published(1)] };
  await expect(causes({ ...gone, as: { archived: true } })).resolves.toEqual([
    'it published 1 PR not yet confirmed merged or closed: o/n#1 (being read now: send with fresh again in a minute)',
  ]);
  await expect(
    causes({ ...gone, polled: { 1: 'MERGED' }, as: { archived: true } }),
  ).resolves.toEqual([]);
  // A deleted session's is gone for good.
  await expect(causes({ ...gone, as: { archived: true, deleted: true } })).rejects.toMatchObject({
    code: 'not_found',
  });
});

test('publishedIn lists each published PR once', () => {
  const refs = unfinishedWork.publishedIn([published(1), merged(1), published(1)]);
  expect(refs.map((r) => prPollerRef.key(r))).toEqual(['o/n#1']);
});
