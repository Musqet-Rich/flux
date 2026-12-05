import { expect, test } from 'vitest';

import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// § 19's repeat rule in the field marshal's phone rules (ADR 0042 §§ 13, 19, marshal-phone.ts):
// a question, or an ask, makes a later one a repeat until the operator's write or answer reaches
// the session, over the real stores. Tree: fm > g, g2; g > c, c2, o; f flat.

const report = (needs: string) => `status: s / needs: ${needs} / next: n`;
const note = (level: 'info' | 'done' | 'blocked', needs = 'none') => ({
  level,
  summary: report(needs),
});

const push = (on: readonly string[] | 'always', type: string, summary: string) => ({
  kind: 'push',
  on,
  message: { type, summary },
});

const mute = { kind: 'mute' };
const asking = ['ask', 'done'];

// The verdict on the `type` event of `session` judged last.
const last = (t: RouterHarness, session: string, type: string) =>
  t.verdicts.findLast((v) => v.session === session && v.type === type)?.verdict;

// The verdicts on every notify of `session`.
const notifies = (t: RouterHarness, session: string) =>
  t.verdicts.filter((v) => v.session === session && v.type === 'notify').map((v) => v.verdict);

test("the operator's write ends a repeat: the next question on the same turn pushes", () => {
  const t = routerHarness();
  t.turn('fm', { provenance: ['operator'], writes: [t.op('go')], end: 'open' });
  t.append('fm', 'notify', note('blocked', 'A or B?'));
  t.op('B')('fm');
  t.append('fm', 'notify', note('blocked', 'deploy now?'));
  t.finish('fm');
  expect(notifies(t, 'fm')).toEqual([
    push(asking, 'notify', report('A or B?')),
    push(asking, 'notify', report('deploy now?')),
  ]);
});

// The field marshal's operator turn, open, with an ask of its own.
const askedOnTurn = (t: RouterHarness): void => {
  t.turn('fm', { provenance: ['operator'], writes: [t.op('go')], end: 'open' });
  t.append('fm', 'ask', { askId: 'k', question: 'A or B?', timeoutAt: 'x' });
};

test("an ask makes a notify asking again a repeat, and the operator's answer ends it", () => {
  const t = routerHarness();
  askedOnTurn(t);
  t.append('fm', 'notify', note('blocked', 'A or B?'));
  t.append('fm', 'ask.answered', { askId: 'k', answer: 'B', by: 'device' });
  t.append('fm', 'notify', note('blocked', 'deploy now?'));
  expect(notifies(t, 'fm')).toEqual([mute, push(asking, 'notify', report('deploy now?'))]);
});

test("off the operator's turn a done with a needs: reports under notifyOnDone, not as a question", () => {
  const t = routerHarness();
  t.turn('fm', { notifies: [note('done', 'a key')] });
  expect(notifies(t, 'fm')).toEqual([push(['done'], 'notify', report('a key'))]);
});

test('an ask on a wake turn makes a held notify asking again a repeat at the end', () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('fm', { provenance: ['wake'], end: 'open' });
  t.append('fm', 'ask', { askId: 'k', question: 'A or B?', timeoutAt: 'x' });
  t.append('fm', 'notify', note('blocked', 'A or B?'));
  t.finish('fm');
  expect([last(t, 'fm', 'ask'), last(t, 'fm', 'turn.ended')]).toEqual([{ kind: 'flat' }, mute]);
});

test('an ask after the operator joins a wake turn makes the next notify a repeat', () => {
  const t = routerHarness();
  t.turn('fm', { provenance: ['wake'], end: 'open' });
  t.op('go')('fm');
  t.append('fm', 'ask', { askId: 'k', question: 'A or B?', timeoutAt: 'x' });
  t.append('fm', 'notify', note('blocked', 'A or B?'));
  expect(last(t, 'fm', 'notify')).toEqual(mute);
});

test("a manager's answer does not end the operator's repeat", () => {
  const t = routerHarness();
  askedOnTurn(t);
  t.append('fm', 'ask.answered', { askId: 'k', answer: 'B', by: 'device', manager: 'g' });
  t.append('fm', 'notify', note('blocked', 'deploy now?'));
  expect(notifies(t, 'fm')).toEqual([mute]);
});

test('a done with a needs: reports on its own after a question in the turn', () => {
  const t = routerHarness();
  t.turn('fm', { notifies: [note('blocked', 'which?'), note('done', 'a key')] });
  expect(notifies(t, 'fm')).toEqual([
    push(asking, 'notify', report('which?')),
    push(['done'], 'notify', report('a key')),
  ]);
});

test('an ask, its repeat, then a done with a needs: pushes the done', () => {
  const t = routerHarness();
  t.turn('fm', { end: 'open' });
  t.append('fm', 'ask', { askId: 'k', question: 'A or B?', timeoutAt: 'x' });
  t.append('fm', 'notify', note('blocked', 'A or B?'));
  t.append('fm', 'notify', note('done', 'a key'));
  expect(notifies(t, 'fm')).toEqual([mute, push(['done'], 'notify', report('a key'))]);
});

test('a wake turn with only a done with a needs: pushes it at the end', () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('fm', { provenance: ['wake'], notifies: [note('done', 'a key')] });
  expect(last(t, 'fm', 'turn.ended')).toEqual(push(['done'], 'notify', report('a key')));
});

test("a wake turn's pending repeat, then a done with a needs:, pushes the done", () => {
  const t = routerHarness();
  t.turn('fm', { notifies: [note('blocked', 'which?')] });
  t.setState('c', 'running');
  const said = [note('blocked', 'which?'), note('done', 'a key')];
  t.turn('fm', { provenance: ['wake'], notifies: said });
  expect(last(t, 'fm', 'turn.ended')).toEqual(push(['done'], 'notify', report('a key')));
});

test('a held question still pushes at the end after a different ask went out and timed out', () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('fm', {
    provenance: ['wake'],
    notifies: [note('blocked', 'retry or skip?')],
    end: 'open',
  });
  t.append('fm', 'ask', { askId: 'k', question: 'which branch?', timeoutAt: 'x' });
  t.append('fm', 'ask.answered', { askId: 'k', answer: '', by: 'timeout' });
  t.finish('fm');
  expect(last(t, 'fm', 'turn.ended')).toEqual(push(asking, 'notify', report('retry or skip?')));
});

test('a wake end whose question repeats an ask still reports its done with a needs:', () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('fm', { provenance: ['wake'], end: 'open' });
  t.append('fm', 'ask', { askId: 'k', question: 'A or B?', timeoutAt: 'x' });
  t.append('fm', 'notify', note('blocked', 'A or B?'));
  t.append('fm', 'notify', note('done', 'a key'));
  t.finish('fm');
  expect(last(t, 'fm', 'turn.ended')).toEqual(push(['done'], 'notify', report('a key')));
});
