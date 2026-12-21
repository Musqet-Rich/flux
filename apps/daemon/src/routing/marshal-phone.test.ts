import { expect, test } from 'vitest';

import type { RouterHarness, Turn } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// The top manager's phone rules at a turn's end (ADR 0042 §§ 13, 19; ADR 0063 § 8), and § 5's
// sender rule for a session outside the tree, judged as the notifier judges, over the real stores.
// Tree: fm > g, g2; g > c, c2, o; f flat. A child's turn with no report routes as silent, a waking
// entry (ADR 0063 § 6); the top manager's reply is its message.

const reply = 'All done here.';

const push = (on: readonly string[] | 'always', type: string, summary: string) => ({
  kind: 'push',
  on,
  message: { type, summary },
});

const mute = { kind: 'mute' };

// The verdict on the `type` event of `session` judged last.
const last = (t: RouterHarness, session: string, type: string) =>
  t.verdicts.findLast((v) => v.session === session && v.type === type)?.verdict;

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
  t.turn('g', { provenance: ['manager:fm'] });
};

test('a relay that leaves the whole tree quiet is "everything has stopped", and spends its mark', () => {
  const t = routerHarness();
  relayed(t);
  woken(t, { replies: [reply] });
  const stopped = last(t, 'fm', 'turn.ended');
  t.setState('c2', 'running');
  t.turn('g', { provenance: ['wake'] });
  woken(t, { replies: [reply] });
  expect(stopped).toEqual(push('always', 'notify', `Everything has stopped. ${reply}`));
  expect(last(t, 'fm', 'turn.ended')).toEqual(mute);
});

test('a waking report queued below keeps "everything has stopped" back (§ 6)', () => {
  const t = routerHarness();
  relayed(t);
  t.turn('c', {
    provenance: ['manager:g'],
    writes: [t.from('g', 'x')],
  });
  woken(t, { replies: [reply] });
  const stopped = push('always', 'notify', `Everything has stopped. ${reply}`);
  expect(last(t, 'fm', 'turn.ended')).not.toEqual(stopped);
});

// ADR 0061: a relay's question is the agent's to push; the box's notice for it is an idle.
test('a relay in a busy tree is judged as an idle', () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  relayed(t);
  woken(t, { replies: ['merge?'] });
  expect(last(t, 'fm', 'turn.ended')).toEqual(push(['idle'], 'session.state', 'Agent finished'));
});

test("a crashed wake turn's stamp rides its ended frame", () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  relayed(t);
  woken(t, { replies: [reply], end: 'crash' });
  expect(last(t, 'fm', 'session.state')).toEqual(push(['idle'], 'session.state', 'Agent finished'));
});

test('a session outside the tree sent work by the field marshal is routed, not pushed', () => {
  const t = routerHarness();
  t.turn('f', {
    provenance: ['manager:fm'],
    writes: [t.from('fm', 'x')],
  });
  const sent = [last(t, 'f', 'turn.ended'), last(t, 'f', 'session.state')];
  t.turn('f', { provenance: ['operator'], writes: [t.op('x')] });
  expect(sent).toEqual([mute, mute]);
  expect(last(t, 'f', 'session.state')).toEqual({ kind: 'flat' });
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
  });
  woken(t, { replies: [reply] });
  const kept = last(t, 'fm', 'turn.ended');
  relayedTo(t, 'c');
  t.router.detaching('c', null);
  t.sessions.clearParent('c');
  t.turn('c', {
    provenance: ['manager:fm'],
    writes: [t.from('fm', 'x')],
  });
  woken(t, { replies: [reply] });
  expect(kept).toEqual(push(['idle'], 'session.state', 'Agent finished'));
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

test("a turn starting while a wake turn is still open carries that turn's stamp", () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  relayed(t);
  const ids = t.inbox.entries('fm', ['queued']).map((e) => e.id);
  t.wake('fm', ids);
  t.turn('fm', { provenance: ['wake'], replies: [reply], end: 'open' });
  t.append('fm', 'turn.started', { provenance: ['self'] });
  expect(last(t, 'fm', 'turn.started')).toEqual(push(['idle'], 'session.state', 'Agent finished'));
});

// ADR 0063 § 3: a flux_push the box rang or held is the agent's own push too, so "everything has
// stopped" goes to the feed only; one the box did not ring leaves the notice to ring.
test('a relay whose wake turn rang with flux_push never pushes "everything has stopped"', () => {
  const rang = routerHarness();
  relayed(rang);
  const ids = rang.inbox.entries('fm', ['queued']).map((e) => e.id);
  rang.wake('fm', ids);
  rang.turn('fm', { provenance: ['wake'], replies: [reply], end: 'open' });
  rang.append('fm', 'push', { text: 'prod is down' });
  rang.finish('fm');
  expect(last(rang, 'fm', 'turn.ended')).toEqual(mute);
  const fed = routerHarness();
  relayed(fed);
  fed.wake(
    'fm',
    fed.inbox.entries('fm', ['queued']).map((e) => e.id),
  );
  fed.turn('fm', { provenance: ['wake'], replies: [reply], end: 'open' });
  fed.append('fm', 'push', { text: 'prod is down', notPushed: true });
  fed.finish('fm');
  expect(last(fed, 'fm', 'turn.ended')).toEqual(
    push('always', 'notify', `Everything has stopped. ${reply}`),
  );
});

// A crash in a wake turn the operator joined is delivery's to page (manager-down.ts): its end is
// judged as today, marked `wake` so the notifier's crash page (crash-page.ts) stays quiet. The
// top manager's `self` turn (a resume after a compaction) is no wake turn: plain flat.
test('a joined wake turn’s crash is marked `wake`; a `self` turn’s is plain flat', () => {
  const t = routerHarness();
  relayed(t);
  const ids = t.inbox.entries('fm', ['queued']).map((e) => e.id);
  t.wake('fm', ids);
  t.turn('fm', { provenance: ['wake', 'operator'], end: 'crash' });
  expect(last(t, 'fm', 'session.state')).toEqual({ kind: 'flat', wake: true });
  t.turn('fm', { provenance: ['self'], end: 'crash' });
  expect(last(t, 'fm', 'session.state')).toEqual({ kind: 'flat' });
});
