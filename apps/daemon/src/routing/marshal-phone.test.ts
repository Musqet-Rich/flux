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

test('a digest flush due below keeps "everything has stopped" back (§ 6)', () => {
  const t = routerHarness();
  relayed(t);
  t.turn('c', {
    provenance: ['manager:g'],
    writes: [t.from('g', 'x', 'batch')],
    notifies: [note('done')],
  });
  woken(t, { notifies: [note('done')] });
  const stopped = push('always', 'notify', `Everything has stopped. ${report('none')}`);
  expect(last(t, 'fm', 'turn.ended')).not.toEqual(stopped);
});

// ADR 0061: a relay's question is the agent's to push; with no plain done it goes as an idle.
test('a relay with no plain done is judged as an idle', () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  relayed(t);
  woken(t, { notifies: [note('info', 'merge?')] });
  expect(last(t, 'fm', 'turn.ended')).toEqual(push(['idle'], 'session.state', 'Agent finished'));
});

test('a wake turn the operator joined is judged as today over the notifies it held back', () => {
  const t = routerHarness();
  t.turn('fm', { provenance: ['wake'], notifies: [note('blocked', 'which?')], end: 'open' });
  t.op('fine')('fm');
  t.finish('fm');
  const blocked = [last(t, 'fm', 'notify'), last(t, 'fm', 'turn.ended')];
  t.turn('fm', { provenance: ['wake'], notifies: [note('done')], end: 'open' });
  t.op('fine')('fm');
  t.finish('fm');
  expect(blocked).toEqual([mute, { kind: 'flat' }]);
  expect(last(t, 'fm', 'turn.ended')).toEqual(push(['done'], 'notify', report('none')));
  expect(last(t, 'fm', 'session.state')).toEqual({ kind: 'flat' });
});

test("a crashed wake turn's stamp rides its ended frame", () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  relayed(t);
  woken(t, { notifies: [note('done')], end: 'crash' });
  expect(last(t, 'fm', 'session.state')).toEqual(push(['done'], 'notify', report('none')));
});

test("on the operator's turn every notify is judged flat", () => {
  const t = routerHarness();
  const told = [note('info', 'pick?'), note('blocked', 'still?'), note('done', 'x')];
  t.turn('fm', { provenance: ['operator'], writes: [t.op('go')], notifies: told });
  expect(notifies(t, 'fm')).toEqual([{ kind: 'flat' }, { kind: 'flat' }, { kind: 'flat' }]);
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
  t.turn('fm', { provenance: ['wake'], notifies: [note('done')], end: 'open' });
  t.op('fine')('fm');
  t.append('fm', 'notify', note('info'));
  t.append('fm', 'notify', note('info'));
  t.finish('fm');
  expect(notifies(t, 'fm')).toEqual([
    mute,
    push(['done'], 'notify', report('none')),
    { kind: 'flat' },
  ]);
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

test('a join judges the held notifies with its own: the newest plain done', () => {
  const done = { level: 'done' as const, summary: 'shipped' };
  const shipped = push(['done'], 'notify', 'shipped');
  const held = [note('blocked', 'which?'), { ...done, summary: 'old' }];
  expect(joinedWith(held, [done])[0]).toEqual(shipped);
  expect(joinedWith([{ ...done, summary: 'old' }], [note('info')])[0]).toEqual(
    push(['done'], 'notify', 'old'),
  );
});

// ADR 0061: a report with a needs: is the agent's to push; a join pushes only the plain done.
test('a join passes over a held report that needs the operator for a later plain done', () => {
  const plain = { level: 'done' as const, summary: 'shipped' };
  expect(joinedWith([note('done', 'review the diff')], [plain])[0]).toEqual(
    push(['done'], 'notify', 'shipped'),
  );
  expect(joinedWith([note('done', 'review the diff')], [note('info')])[0]).toEqual({
    kind: 'flat',
  });
});

test('a held notify outlives an ask opened mid wake turn', () => {
  const t = routerHarness();
  t.turn('fm', { provenance: ['wake'], notifies: [note('done')], end: 'open' });
  t.setState('fm', 'waiting_user');
  t.setState('fm', 'running');
  t.op('fine')('fm');
  t.append('fm', 'notify', note('info'));
  expect(last(t, 'fm', 'notify')).toEqual(push(['done'], 'notify', report('none')));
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
  t.setState('c2', 'running');
  relayed(t);
  const ids = t.inbox.entries('fm', ['queued']).map((e) => e.id);
  t.wake('fm', ids);
  t.turn('fm', { provenance: ['wake'], notifies: [note('done')], end: 'open' });
  t.append('fm', 'turn.started', { provenance: ['self'] });
  expect(last(t, 'fm', 'turn.started')).toEqual(push(['done'], 'notify', report('none')));
});

// A plain done the agent pushed itself (ADR 0061), or marked urgent: rung once, when it came.
const pushedDone = { ...note('done'), push: true } as Notify;
const urgentDone = { ...note('done'), urgent: true } as Notify;

test('a join never pushes again a held done the agent pushed itself', () => {
  expect(joinedWith([pushedDone], [note('info')])[0]).toEqual({ kind: 'flat' });
  expect(joinedWith([urgentDone], [note('info')])[0]).toEqual({ kind: 'flat' });
});

test("a joined wake turn's end never pushes again a held done the agent pushed itself", () => {
  const t = routerHarness();
  t.turn('fm', { provenance: ['wake'], notifies: [pushedDone], end: 'open' });
  t.op('fine')('fm');
  t.finish('fm');
  expect(last(t, 'fm', 'turn.ended')).toEqual({ kind: 'flat' });
});

test("a relay's end never pushes again a done the agent pushed itself", () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  relayed(t);
  woken(t, { notifies: [pushedDone] });
  expect(last(t, 'fm', 'turn.ended')).toEqual(push(['idle'], 'session.state', 'Agent finished'));
});

// ADR 0063 § 3: a flux_push the box rang or held is the agent's own push too, so "everything has
// stopped" goes to the feed only; one the box did not ring leaves the notice to ring.
test('a relay whose wake turn rang with flux_push never pushes "everything has stopped"', () => {
  const rang = routerHarness();
  relayed(rang);
  const ids = rang.inbox.entries('fm', ['queued']).map((e) => e.id);
  rang.wake('fm', ids);
  rang.turn('fm', { provenance: ['wake'], notifies: [note('done')], end: 'open' });
  rang.append('fm', 'push', { text: 'prod is down' });
  rang.finish('fm');
  expect(last(rang, 'fm', 'turn.ended')).toEqual(mute);
  const fed = routerHarness();
  relayed(fed);
  fed.wake(
    'fm',
    fed.inbox.entries('fm', ['queued']).map((e) => e.id),
  );
  fed.turn('fm', { provenance: ['wake'], notifies: [note('done')], end: 'open' });
  fed.append('fm', 'push', { text: 'prod is down', notPushed: true });
  fed.finish('fm');
  expect(last(fed, 'fm', 'turn.ended')).toEqual(
    push('always', 'notify', `Everything has stopped. ${report('none')}`),
  );
});
