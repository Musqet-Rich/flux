import { expect, test } from 'vitest';

import type { TurnFacts, TurnKind, TurnNotify } from './classify-turn.ts';
import { classifyTurn } from './classify-turn.ts';

const report = (needs: string): string => `status: s / needs: ${needs} / next: n`;

const n = (level: TurnNotify['level'], summary: string, repeat = false): TurnNotify => ({
  level,
  summary,
  repeat,
});

const done = n('done', report('none'));
const doneAsking = n('done', report('review the PR'));
const blocked = n('blocked', report('pick A or B'));
const blockedRepeat = n('blocked', report('still A or B'), true);
const info = n('info', report('none'));
const infoAsking = n('info', report('approve deploy'));
const infoRepeat = n('info', report('approve deploy, again'), true);
const garbled = n('info', 'working on it');
const garbledDone = n('done', 'finished');

const facts = (over: Partial<TurnFacts>): TurnFacts => ({
  notifies: [],
  wake: false,
  completion: false,
  ...over,
});

const classify = (over: Partial<TurnFacts>): [TurnKind, boolean, boolean] => {
  const c = classifyTurn(facts(over));
  return [c.kind, c.waking, c.stopped];
};

// [case, facts, kind, waking, stopped]
test.each<[string, Partial<TurnFacts>, TurnKind, boolean, boolean]>([
  // Ranking: blocked, then a new needs:, then done, then info; repeats only when nothing else.
  ['blocked beats a later done', { notifies: [blocked, done] }, 'blocked', true, false],
  ['a new needs: beats a done', { notifies: [done, infoAsking] }, 'needs', true, false],
  ['done beats info', { notifies: [info, done, info] }, 'done', true, false],
  ['a repeat leaves the ranking', { notifies: [blockedRepeat, done] }, 'done', true, false],
  ['info beats a repeat', { notifies: [infoRepeat, info] }, 'info', false, false],
  // A repeat is a report, not a missing one: still a blocked, so never `stopped`.
  ['a lone repeat is digest', { notifies: [blockedRepeat] }, 'repeat', false, false],
  ['a repeated needs: is digest', { notifies: [infoRepeat], wake: true }, 'repeat', false, false],
  [
    'an unparseable repeated blocked',
    { notifies: [n('blocked', 'still stuck', true)] },
    'repeat',
    false,
    false,
  ],
  // Missing or unparseable reports wake.
  ['no report at all', {}, 'none', true, true],
  // A turn the agent paused to compact reports after it (ADR 0055).
  ['no report, paused to compact', { paused: true }, 'none', false, true],
  // A session waiting on a PR is woken by the wait's end (ADR 0058 § 5); a blocked, a done and an
  // unparseable report still wake.
  ['no report, waiting on a PR', { waiting: true }, 'none', false, true],
  ['a blocked, waiting on a PR', { waiting: true, notifies: [blocked] }, 'blocked', true, false],
  ['a done, waiting on a PR', { waiting: true, notifies: [done] }, 'done', true, false],
  ['an unparseable info, waiting', { waiting: true, notifies: [garbled] }, 'info', true, true],
  ['an unparseable info', { notifies: [garbled], wake: true }, 'info', true, true],
  ['an unparseable done', { notifies: [garbledDone], wake: true }, 'done', true, false],
  ['an unparseable blocked', { notifies: [n('blocked', 'help')] }, 'blocked', true, false],
  // A done off a wake turn wakes.
  ['a done', { notifies: [done] }, 'done', true, false],
  // Wake turns: a general's progress is digest, unless the subtree is quiet (completion) or it
  // asks something.
  ['progress done', { notifies: [done], wake: true }, 'done', false, false],
  ['a progress done that asks', { notifies: [doneAsking], wake: true }, 'done', true, false],
  ['progress info', { notifies: [info], wake: true }, 'info', false, true],
  [
    'structural completion',
    { notifies: [done], wake: true, completion: true },
    'done',
    true,
    false,
  ],
  // Pure progress is digest from any turn (ADR 0047).
  ['an info off a wake turn', { notifies: [info] }, 'info', false, true],
])('%s', (_, over, kind, waking, stopped) => {
  expect(classify(over)).toEqual([kind, waking, stopped]);
});

test('the entry carries every summary, and the deciding report and question', () => {
  const c = classifyTurn(facts({ notifies: [info, blocked, done] }));
  expect(c.summaries).toEqual([info.summary, blocked.summary, done.summary]);
  expect(c.report?.needs).toBe('pick A or B');
  expect(c.needs).toBe('pick A or B');
});

test('within a rank the latest notify decides', () => {
  const later = n('blocked', report('pick C'));
  expect(classifyTurn(facts({ notifies: [blocked, later] })).needs).toBe('pick C');
});

test('a quiet done carries no question', () => {
  expect(classifyTurn(facts({ notifies: [done] })).needs).toBeNull();
  expect(classifyTurn(facts({ notifies: [doneAsking] })).needs).toBe('review the PR');
});

test('hasDone holds when a question outranks the done', () => {
  const c = classifyTurn(facts({ notifies: [done, infoAsking] }));
  expect([c.kind, c.hasDone, c.stopped]).toEqual(['needs', true, false]);
  expect(classifyTurn(facts({ notifies: [info] })).hasDone).toBe(false);
});

test('deciding points at the deciding summary, or null for none', () => {
  expect(classifyTurn(facts({ notifies: [info, blocked, done] })).deciding).toBe(1);
  expect(classifyTurn(facts({})).deciding).toBeNull();
});
