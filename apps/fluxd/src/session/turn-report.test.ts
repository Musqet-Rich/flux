import { expect, test } from 'vitest';

import { type AtEnd, type SaidOfTurn, turnReport } from './turn-report.ts';

const own: SaidOfTurn = { kind: 'done', needs: 'none', status: 'All of it.', next: null };
const turn = {
  said: 'The last words.',
  saidWhenAsked: undefined,
  report: undefined,
  hasCompacted: false,
};
const end: AtEnd = {
  how: 'finished',
  isManaged: true,
  isStopping: false,
  goesOn: false,
  isOwnOrder: false,
};
const missing = { kind: 'stopped', needs: 'none', code: 'no_report' };

test.each<[string, Partial<typeof turn> | object, Partial<AtEnd>, object | undefined]>([
  ['the agent reported', { report: own }, {}, own],
  ['it reported, and a message waits', { report: own }, { goesOn: true }, own],
  ['it reported, and it was too late to stop it', { report: own }, { isStopping: true }, own],
  ['it did not', {}, {}, { ...missing, status: 'The last words.' }],
  [
    'it was asked and said more',
    { saidWhenAsked: 'Before.' },
    {},
    { ...missing, status: 'Before.' },
  ],
  ['it goes on by itself', {}, { goesOn: true }, undefined],
  ['somebody stops it', {}, { isStopping: true }, undefined],
  ['it reported, and was stopped', { report: own }, { how: 'stopped' }, undefined],
  ['it reported, and failed', { report: own }, { how: 'failed' }, undefined],
  ['it reported, and the service was lost', { report: own }, { how: 'out' }, undefined],
  ['it failed', {}, { how: 'failed' }, undefined],
  [
    'it failed with the question',
    { saidWhenAsked: 'Before.', report: own },
    { how: 'failed' },
    { ...missing, status: 'Before.' },
  ],
  [
    'it was lost to the service with the question',
    { saidWhenAsked: 'a' },
    { how: 'out' },
    undefined,
  ],
  ['it reports to nobody', { report: own }, { isManaged: false }, undefined],
])('what is written of a turn when %s', (_, told, at, report) => {
  expect(turnReport.atEnd({ ...turn, ...told }, { ...end, ...at })).toEqual(report);
});

test('a last reply that asks something needs the manager, and one that is empty has fixed words', () => {
  expect(turnReport.atEnd({ ...turn, said: 'Which one?\n' }, end)).toEqual({
    ...missing,
    needs: 'manager',
    status: 'Which one?',
  });
  expect(turnReport.atEnd({ ...turn, said: ' \n' }, end)?.status).toBe(
    'The turn ended without a report, and the agent wrote no reply in it.',
  );
});

test('a longer reply than a report may be is cut, says so, and has no half character', () => {
  const whole = 'x'.repeat(4000);
  expect(turnReport.atEnd({ ...turn, said: whole }, end)?.status).toBe(whole);
  for (const said of [`${whole}y`, '\u{1F600}'.repeat(3000), `y${'\u{1F600}'.repeat(3000)}`]) {
    const status = String(turnReport.atEnd({ ...turn, said }, end)?.status);
    expect(status.length).toBeLessThanOrEqual(4000);
    expect(status.length).toBeGreaterThan(3990);
    expect(status).toContain(
      `\n\n[Flux cut this here. The whole reply has ${String(said.length)} characters.]`,
    );
    expect(status.isWellFormed()).toBe(true);
  }
});

// Its last reply is a question each time.
test.each<[SaidOfTurn['kind'], SaidOfTurn['needs'], boolean]>([
  ['question', 'none', true],
  ['question', 'manager', true],
  ['question', 'operator', true],
  ['blocked', 'none', true],
  ['blocked', 'manager', true],
  ['blocked', 'operator', true],
  ['done', 'operator', true],
  ['progress', 'operator', true],
  ['done', 'manager', false],
  ['progress', 'manager', false],
  ['done', 'none', false],
  ['progress', 'none', false],
])('a report of the agent alone decides whether it needs somebody: %s, %s', (kind, needs, does) => {
  expect(turnReport.asks({ ...turn, said: 'Which one?' }, { ...own, kind, needs })).toBe(does);
});

test('without one of its own the last reply decides, and that is the one before the question', () => {
  const asking = { ...turn, said: 'Which one?' };
  expect(turnReport.asks(turn)).toBe(false);
  expect(turnReport.asks(asking)).toBe(true);
  expect(turnReport.asks(asking, turnReport.atEnd(asking, end))).toBe(true);
  expect(turnReport.asks(turn, turnReport.atEnd(turn, end))).toBe(false);
  expect(turnReport.asks({ ...asking, saidWhenAsked: 'It is done.' })).toBe(false);
});
