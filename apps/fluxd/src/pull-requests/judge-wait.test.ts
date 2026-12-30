import { expect, test } from 'vitest';

import { detailsAs, seenAs } from '../../test/hand-github.ts';
import { fine, judgedBy, since } from '../../test/judged-by.ts';
import { openPullRequest } from '../../test/watch-world.ts';
import { judgeWait } from './judge-wait.ts';
import type { Look } from './pull-request-looks.ts';
import type { SeenDetails } from './pull-request-answer.ts';

const lookAt = (at: number): Look => ({ at, seen: seenAs({ checks: 'passed' }), details: fine });

const minute = 60_000;
test('passed takes two looks a minute apart after it began', () => {
  expect(judgedBy([{ at: 0.5 }])).toBe('goes on');
  expect(judgedBy([{ at: 0.5 }, { at: 1.5 }])).toEqual(['passed', 1]);
  // One look was put forward.
  expect(judgedBy([{ at: 0.5 }, { at: 0.8 }])).toBe('goes on');
  expect(judgedBy([{ at: 0.5 }, { at: 0.8 }, { at: 1.5 }])).toEqual(['passed', 2]);
  // GitHub was asked before it began, or at that moment.
  expect(judgedBy([{ at: -1 }, { at: 0 }, { at: 1 }])).toBe('goes on');
});

test('a push in between begins anew', () => {
  const pushed = { seen: { head: 'def' } };
  expect(judgedBy([{ at: 1 }, { at: 2, ...pushed }])).toBe('goes on');
  expect(judgedBy([{ at: 1 }, { at: 2, ...pushed }, { at: 3, ...pushed }])).toEqual(['passed', 2]);
});

test('a check that starts late, or was run again, begins anew', () => {
  const late = detailsAs({ build: 'passed', lint: 'passed', e2e: 'running' });
  const done = detailsAs({ build: 'passed', lint: 'passed', e2e: 'passed' });
  expect(judgedBy([{ at: 1 }, { at: 2, details: late }, { at: 3 }])).toBe('goes on');
  // It was not seen while it ran.
  expect(judgedBy([{ at: 1 }, { at: 2, details: done }])).toBe('goes on');
  expect(judgedBy([{ at: 1 }, { at: 2, details: done }, { at: 3, details: done }])).toEqual([
    'passed',
    2,
  ]);
  expect(judgedBy([{ at: 1 }, { at: 2, seen: { checks: 'running' } }])).toBe('goes on');
});

test('the order in which GitHub names them does not matter', () => {
  const turned = detailsAs({ lint: 'passed', build: 'passed' });
  expect(judgedBy([{ at: 1 }, { at: 2, details: turned }])).toEqual(['passed', 1]);
});

test('a failure waits for the others, so that all are told at once', () => {
  const seen = { checks: 'failed' } as const;
  const some = detailsAs({ build: 'failed', lint: 'running' });
  const all = detailsAs({ build: 'failed', lint: 'failed' });
  expect(judgedBy([1, 2, 3].map((at) => ({ at, seen, details: some })))).toBe('goes on');
  const ended = [2, 3].map((at) => ({ at, seen, details: all }));
  expect(judgedBy([{ at: 1, seen, details: some }, ...ended])).toEqual(['failed', 2]);
});

test.each([
  ['untested', null, detailsAs()],
  ['untested', null, detailsAs({ build: 'skipped' })],
  ['unreadable', 'unknown', detailsAs()],
] as const)('%s is said after two looks as well', (end, checks, details) => {
  const seen = { checks };
  expect(judgedBy([{ at: 1, seen, details }])).toBe('goes on');
  expect(judgedBy([1, 2].map((at) => ({ at, seen, details })))).toEqual([end, 1]);
});

test('a check that was named has to be among them', () => {
  const looks = [{ at: 1 }, { at: 2 }];
  expect(judgedBy(looks, { check: 'e2e' })).toBe('goes on');
  expect(judgedBy(looks, { check: ' Lint' })).toEqual(['passed', 1]);
  const none = looks.map(({ at }) => ({ at, seen: { checks: null }, details: detailsAs() }));
  expect(judgedBy(none, { check: 'e2e' })).toBe('goes on');
  // Whether it is, nobody can say.
  const more = looks.map(({ at }) => ({ at, details: { ...fine, hasMore: true } }));
  expect(judgedBy(more, { check: 'e2e' })).toEqual(['passed', 1]);
  // A failure is told without it.
  const failed = looks.map(({ at }) => ({ at, seen: { checks: 'failed' } as const }));
  expect(judgedBy(failed, { check: 'e2e' })).toEqual(['failed', 1]);
});

test('once the commit that was named is not the last any more, that is told at once', () => {
  const [has, other] = [{ head: 'ABCDEF1234' }, { head: 'def' }];
  const wait = { commit: 'abcdef1' };
  expect(
    judgedBy(
      [
        { at: 1, seen: has },
        { at: 2, seen: has },
      ],
      wait,
    ),
  ).toEqual(['passed', 1]);
  expect(
    judgedBy(
      [
        { at: 1, seen: has },
        { at: 2, seen: other },
      ],
      wait,
    ),
  ).toEqual(['moved', 1]);
});

test('one that was just pushed may not be there at the first look', () => {
  const wait = { commit: 'abcdef1' };
  const [has, old, none] = [{ head: 'abcdef1234' }, { head: 'def' }, { head: null }];
  expect(
    judgedBy(
      [
        { at: 1, seen: old },
        { at: 2, seen: has },
      ],
      wait,
    ),
  ).toBe('goes on');
  expect(
    judgedBy(
      [
        { at: 1, seen: old },
        { at: 1.5, seen: old },
      ],
      wait,
    ),
  ).toBe('goes on');
  expect(
    judgedBy(
      [
        { at: 1, seen: old },
        { at: 2, seen: old },
      ],
      wait,
    ),
  ).toEqual(['moved', 1]);
  expect(
    judgedBy(
      [
        { at: 1, seen: none },
        { at: 2, seen: none },
      ],
      wait,
    ),
  ).toEqual(['moved', 1]);
  // What stands with the other one is not about it.
  const conflicts = detailsAs({}, { hasConflicts: true });
  expect(judgedBy([{ at: 1, seen: old, details: conflicts }], wait)).toBe('goes on');
});

test('that it is merged or closed is told at once, also by a look from before it began', () => {
  expect(judgedBy([{ at: -1, seen: { state: 'merged' } }])).toEqual(['merged', 0]);
  expect(judgedBy([{ at: 1, seen: { state: 'closed' } }], { commit: 'fff0000' })).toEqual([
    'closed',
    0,
  ]);
});

test('conflicts are told at the first look', () => {
  const details = detailsAs({ build: 'running' }, { hasConflicts: true });
  expect(judgedBy([{ at: 1, details }])).toEqual(['conflicts', 0]);
  expect(judgedBy([{ at: -1, details }])).toBe('goes on');
});

const changes = { review: 'changes' } as const;
const askedAt = (at: number): SeenDetails => detailsAs({}, { changesAt: since + at * minute });

test('only a review that asks for changes since it began is told', () => {
  // From before: its author has pushed, and waits for the next look of the reviewer.
  const old = { at: 1, seen: { ...changes, checks: 'running' }, details: askedAt(-5) } as const;
  expect(judgedBy([old], {}, changes)).toBe('goes on');
  expect(judgedBy([{ ...old, details: askedAt(1) }], {}, changes)).toEqual(['changes', 0]);
  // Nobody knew of it, as the last look was before it.
  expect(judgedBy([old], {}, { review: 'required' })).toEqual(['changes', 0]);
  expect(judgedBy([old], {}, { review: undefined })).toBe('goes on');
  // GitHub does not say when.
  expect(judgedBy([{ ...old, details: detailsAs() }], {}, changes)).toBe('goes on');
});

test('what was seen for a wait from before counts for this one no more', () => {
  const known = openPullRequest('github.com/team/web#1');
  const { memory } = judgeWait(known, { since: 0 }, lookAt(minute), { since: 0 });
  const next = judgeWait(known, { since: 1.5 * minute }, lookAt(2 * minute), memory);
  expect(next.end).toBeUndefined();
  expect(next.memory).toMatchObject({ since: 1.5 * minute, calm: { at: 2 * minute } });
});
