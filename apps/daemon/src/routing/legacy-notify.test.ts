import { expect, test } from 'vitest';

import { legacyNotify } from './legacy-notify.ts';
import { turnOutcome } from './turn-outcome.ts';
import { turnTally } from './turn-tally.ts';

// The phone rule's reading of an older build's notifies (ADR 0063 slice 9): routing calls the
// turn silent, the phone rule still sees its report or question.

const tally = (notifies: { level: 'info' | 'done' | 'blocked'; summary: string }[]) => ({
  ...turnTally.fresh(),
  notifies,
});

test('a turn that only notified routes as silent, and the phone rule still reads its notifies', () => {
  const done = tally([{ level: 'done', summary: 'status: s / needs: none / next: n' }]);
  const routed = turnOutcome.of(done, false);
  expect(routed).toMatchObject({ kind: 'stopped', waking: true, reported: false, asked: null });
  expect(legacyNotify.of(routed, done)).toMatchObject({
    kind: 'stopped',
    reported: true,
    asked: null,
    text: 'status: s / needs: none / next: n',
  });
  const blocked = tally([{ level: 'blocked', summary: 'need a key' }]);
  expect(legacyNotify.of(turnOutcome.of(blocked, false), blocked)).toMatchObject({
    reported: true,
    text: 'need a key',
  });
  const loose = tally([{ level: 'info', summary: 'looking' }]);
  expect(legacyNotify.of(turnOutcome.of(loose, false), loose)).toMatchObject({
    reported: false,
    text: 'looking',
  });
});

test('a turn with no notify, or one that reported, is left as routed', () => {
  const quiet = turnTally.fresh();
  const routed = turnOutcome.of(quiet, false);
  expect(legacyNotify.of(routed, quiet)).toBe(routed);
  expect(legacyNotify.of(undefined, quiet)).toBeUndefined();
  const both = {
    ...tally([{ level: 'blocked' as const, summary: 'x' }]),
    reports: [{ kind: 'progress' as const, needs: 'none' as const, status: 's', next: '' }],
  };
  const typed = turnOutcome.of(both, false);
  expect(legacyNotify.of(typed, both)).toBe(typed);
});
