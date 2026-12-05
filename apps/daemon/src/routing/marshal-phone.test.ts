import { expect, test } from 'vitest';

import type { RouterHarness, Turn } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// The field marshal's phone rules at a turn's end (ADR 0042 §§ 13, 19), and § 5's sender rule for
// a session outside the tree, judged as the notifier judges, over the real stores. Tree: fm > g,
// g2; g > c, c2, o; f flat.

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

type Notify = ReturnType<typeof note>;
const asking = ['ask', 'done'];

// The verdict on the `type` event of `session` judged last.
const last = (t: RouterHarness, session: string, type: string) =>
  t.verdicts.findLast((v) => v.session === session && v.type === type)?.verdict;

// The verdicts on every notify of `session`.
const notifies = (t: RouterHarness, session: string) =>
  t.verdicts.filter((v) => v.session === session && v.type === 'notify').map((v) => v.verdict);

// Delivers `fm`'s queued entries as a wake (§ 7), then runs its wake turn.
const woken = (t: RouterHarness, turn: Turn): void => {
  const ids = t.inbox.entries('fm', ['queued']).map((e) => e.id);
  t.wake('fm', ids);
  t.turn('fm', { ...turn, provenance: ['wake'] });
};

// The field marshal's operator turn sends to `g`, marking it for a relay; then `g` reports back.
const relayed = (t: RouterHarness): void => {
  t.turn('fm', { provenance: ['operator'], writes: [t.op('ask g')], end: 'open' });
  t.append('g', 'manager.acted', { actor: 'fm', action: 'send', target: 'g', detail: 'x' });
  t.finish('fm');
  t.turn('g', { provenance: ['manager:fm'], notifies: [note('done')] });
};

test('a relay that leaves the whole tree quiet is "everything has stopped", and spends its mark', () => {
  const t = routerHarness();
  relayed(t);
  woken(t, { notifies: [note('done')] });
  const stopped = last(t, 'fm', 'turn.ended');
  t.setState('c2', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [note('done')] });
  woken(t, { notifies: [note('done')] });
  expect(stopped).toEqual(push('always', 'notify', `Everything has stopped. ${report('none')}`));
  expect(last(t, 'fm', 'turn.ended')).toEqual(mute);
});

test("a relay pushes the field marshal's new question", () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  relayed(t);
  woken(t, { notifies: [note('info', 'merge?')] });
  expect(last(t, 'fm', 'turn.ended')).toEqual(push(asking, 'notify', report('merge?')));
});

test('a wake turn the operator joined is judged as today over the notifies it held back', () => {
  const t = routerHarness();
  t.turn('fm', { provenance: ['wake'], notifies: [note('blocked', 'which?')], end: 'open' });
  t.op('fine')('fm');
  t.finish('fm');
  expect(last(t, 'fm', 'notify')).toEqual(mute);
  expect(last(t, 'fm', 'turn.ended')).toEqual(push(asking, 'notify', report('which?')));
  expect(last(t, 'fm', 'session.state')).toEqual({ kind: 'flat' });
});

test("a crashed wake turn's stamp rides its ended frame", () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [note('blocked', 'which key?')] });
  woken(t, { notifies: [note('blocked', 'which key?')], end: 'crash' });
  expect(last(t, 'fm', 'session.state')).toEqual(push(asking, 'notify', report('which key?')));
});

test("a question restated beside a child's new one, carried by the wake, is not a repeat", () => {
  const t = routerHarness();
  t.turn('fm', { notifies: [note('blocked', 'pick A?')] });
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [note('blocked', 'which key?')] });
  woken(t, { notifies: [note('blocked', 'pick A, and which key?')] });
  const summary = report('pick A, and which key?');
  expect(last(t, 'fm', 'turn.ended')).toEqual(push(asking, 'notify', summary));
});

test("on the operator's turn a question qualifies under either trigger, once", () => {
  const t = routerHarness();
  const told = [note('info', 'pick?'), note('blocked', 'still?'), note('done', 'x')];
  t.turn('fm', { provenance: ['operator'], writes: [t.op('go')], notifies: told });
  expect(notifies(t, 'fm')).toEqual([
    push(asking, 'notify', report('pick?')),
    mute,
    { kind: 'flat' },
  ]);
});

test('a session outside the tree sent work by the field marshal is routed, not pushed', () => {
  const t = routerHarness();
  t.turn('f', {
    provenance: ['manager:fm'],
    writes: [t.from('fm', 'x')],
    notifies: [note('done')],
  });
  const sent = [last(t, 'f', 'notify'), last(t, 'f', 'session.state')];
  t.turn('f', { provenance: ['operator'], writes: [t.op('x')], notifies: [note('done')] });
  expect(sent).toEqual([mute, mute]);
  expect(last(t, 'f', 'notify')).toEqual({ kind: 'flat' });
});

test("a turn's idle verdict does not outlive a crash", () => {
  const t = routerHarness();
  t.turn('fm', { provenance: ['wake'], end: 'open' });
  t.append('fm', 'turn.ended', {});
  t.setState('fm', 'ended', 'agent exited with 1');
  t.setState('fm', 'running');
  t.setState('fm', 'idle', 'agent closed');
  expect(last(t, 'fm', 'session.state')).toEqual({ kind: 'flat' });
});

test("the first notify after the operator joins a wake turn carries what it held; later ones don't", () => {
  const t = routerHarness();
  t.turn('fm', { provenance: ['wake'], notifies: [note('blocked', 'which?')], end: 'open' });
  t.op('fine')('fm');
  t.append('fm', 'notify', note('info'));
  t.finish('fm');
  const carried = [last(t, 'fm', 'notify'), last(t, 'fm', 'turn.ended')];
  t.turn('fm', { provenance: ['wake'], notifies: [note('blocked', 'which?')], end: 'open' });
  t.op('fine')('fm');
  t.append('fm', 'notify', note('info', 'and the region?'));
  t.finish('fm');
  expect(carried).toEqual([push(asking, 'notify', report('which?')), { kind: 'flat' }]);
  expect(last(t, 'fm', 'notify')).toEqual(push(asking, 'notify', report('and the region?')));
  expect(last(t, 'fm', 'turn.ended')).toEqual({ kind: 'flat' });
});

// The field marshal's operator turn sends to `session`, marking it for a relay.
const relayedTo = (t: RouterHarness, session: string): void => {
  t.turn('fm', { provenance: ['operator'], writes: [t.op('ask')], end: 'open' });
  t.append(session, 'manager.acted', { actor: 'fm', action: 'send', target: session, detail: 'x' });
  t.finish('fm');
};

test("a relay mark survives a move within the relaying manager's subtree, not a detach", () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  relayedTo(t, 'c');
  t.router.detaching('c', 'g2');
  t.sessions.setParent('c', 'g2');
  t.turn('c', {
    provenance: ['manager:fm'],
    writes: [t.from('fm', 'x')],
    notifies: [note('done')],
  });
  woken(t, { notifies: [note('done')] });
  const kept = last(t, 'fm', 'turn.ended');
  relayedTo(t, 'c');
  t.router.detaching('c', null);
  t.sessions.clearParent('c');
  t.turn('c', {
    provenance: ['manager:fm'],
    writes: [t.from('fm', 'x')],
    notifies: [note('done')],
  });
  woken(t, { notifies: [note('done')] });
  expect(kept).toEqual(push(['done'], 'notify', report('none')));
  expect(last(t, 'fm', 'turn.ended')).toEqual(mute);
});

test('a routing switch forgets what a turn left for its idle', () => {
  const t = routerHarness();
  t.turn('fm', { provenance: ['wake'], end: 'open' });
  t.append('fm', 'turn.ended', {});
  t.settings.setRouting(false);
  t.router.switched(false);
  t.settings.setRouting(true);
  t.router.switched(true);
  t.setState('fm', 'idle');
  expect(last(t, 'fm', 'session.state')).toEqual({ kind: 'flat' });
});

// A wake turn that restates the field marshal's question X, then the operator writes and the turn
// sends `after`.
const joinedAfter = (t: RouterHarness, after: Notify[]): void => {
  t.turn('fm', { provenance: ['wake'], notifies: [note('info', 'X?')], end: 'open' });
  t.op('Y')('fm');
  for (const n of after) t.append('fm', 'notify', n);
  t.finish('fm');
};

// A wake turn holding `held`, joined by the operator, then sent `after`; its notify verdicts.
const joinedWith = (held: Notify[], after: Notify[]) => {
  const t = routerHarness();
  t.turn('fm', { provenance: ['wake'], notifies: held, end: 'open' });
  t.op('fine')('fm');
  for (const n of after) t.append('fm', 'notify', n);
  t.finish('fm');
  return [...notifies(t, 'fm').slice(held.length), last(t, 'fm', 'turn.ended')];
};

test('after a join that pushed a held question, every later question is a repeat', () => {
  const after = [note('info'), note('blocked', 'and now?'), note('info', 'and then?')];
  expect(joinedWith([note('blocked', 'which?')], after)).toEqual([
    push(asking, 'notify', report('which?')),
    mute,
    mute,
    { kind: 'flat' },
  ]);
});

test('a join judges the held notifies with its own: a held question wins, else the newest done', () => {
  const done = { level: 'done' as const, summary: 'shipped' };
  const held = [note('blocked', 'which?'), { ...done, summary: 'old' }];
  expect(joinedWith(held, [done])[0]).toEqual(push(asking, 'notify', report('which?')));
  expect(joinedWith([{ ...done, summary: 'old' }], [done])[0]).toEqual(
    push(['done'], 'notify', 'shipped'),
  );
});

test('a held notify outlives an ask opened mid wake turn', () => {
  const t = routerHarness();
  t.turn('fm', { provenance: ['wake'], notifies: [note('blocked', 'which?')], end: 'open' });
  t.setState('fm', 'waiting_user');
  t.setState('fm', 'running');
  t.op('fine')('fm');
  t.append('fm', 'notify', note('info'));
  expect(last(t, 'fm', 'notify')).toEqual(push(asking, 'notify', report('which?')));
});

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

test('a question a wake turn held as a repeat is never pushed once the operator answers', () => {
  const t = routerHarness();
  t.turn('fm', { notifies: [note('info', 'X?')] });
  joinedAfter(t, [note('info')]);
  const carried = [last(t, 'fm', 'notify'), last(t, 'fm', 'turn.ended')];
  joinedAfter(t, []);
  expect(carried).toEqual([{ kind: 'flat' }, { kind: 'flat' }]);
  expect(last(t, 'fm', 'turn.ended')).toEqual({ kind: 'flat' });
});

test("a turn starting while a wake turn is still open carries that turn's stamp", () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('fm', { provenance: ['wake'], notifies: [note('blocked', 'which?')], end: 'open' });
  t.append('fm', 'turn.started', { provenance: ['self'] });
  expect(last(t, 'fm', 'turn.started')).toEqual(push(asking, 'notify', report('which?')));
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
