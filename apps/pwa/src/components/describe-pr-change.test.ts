import type { PrChanged } from '@flux/protocol';
import { expect, test } from 'vitest';

import { describeEvent } from './describe-event.ts';
import type { EventView } from './event-view.ts';

// A `pr.changed` row (ADR 0045): the PR, what happened to it, a tone, and a tap to the PR.

const base = {
  repo: 'o/r',
  number: 12,
  url: 'https://github.com/o/r/pull/12',
  headSha: 'abcdef123',
};

type Change = Omit<PrChanged, keyof typeof base>;

const row = (payload: Change) =>
  describeEvent({
    seq: 1,
    ts: '2026-12-04T19:00:00Z',
    session: 's1',
    type: 'pr.changed',
    payload: { ...base, ...payload },
  });

test.each<[Change, string, EventView['tone']]>([
  [{ change: 'merged' }, 'merged', 'ok'],
  [{ change: 'closed' }, 'closed without merging', 'warn'],
  [{ change: 'checks_passed' }, 'checks passed', 'ok'],
  [{ change: 'conflict' }, 'has a merge conflict', 'warn'],
  [
    { change: 'checks_failed', failedChecks: ['check', 'e2e'] },
    'checks failed: check, e2e',
    'error',
  ],
  [{ change: 'checks_failed' }, 'checks failed', 'error'],
  [{ change: 'review', reviewState: 'APPROVED', reviewer: 'octo' }, 'approved by octo', null],
  [
    { change: 'review', reviewState: 'CHANGES_REQUESTED', reviewer: 'octo' },
    'changes requested by octo',
    'warn',
  ],
  [{ change: 'review', reviewState: 'COMMENTED', reviewer: '' }, 'reviewed', null],
  [{ change: 'review', reviewState: 'SOMETHING_NEW' }, 'something new', null],
  [
    { change: 'review', reviewState: 'DISMISSED', reviewer: 'octo' },
    'review by octo dismissed',
    null,
  ],
  [{ change: 'head' }, 'new head abcdef1', null],
  [{ change: 'labelled_later' }, 'labelled later', null],
])('%j reads "%s"', (payload, text, tone) => {
  expect(row(payload)).toEqual({
    kind: 'link',
    text: `Pull request #12 ${text} · o/r`,
    detail: undefined,
    tone,
    href: base.url,
    icon: 'pullRequest',
  });
});
