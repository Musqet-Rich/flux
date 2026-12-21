import type { FluxEvent, KnownEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { RouterHarness, Turn } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';
import { openDatabase } from '../open-database.ts';
import { treeIndex } from '../tree/tree-index.ts';
import { createRoutingMarks } from './create-routing-marks.ts';
import { phoneRule } from './phone-rule.ts';

// ADR 0042 §§ 13 and 22's phone rule, judged before the router reads each event, over the real
// stores. Tree: fm > g, g2; g > c, c2, o; f flat. A child's turn with no report routes as silent,
// a waking entry (ADR 0063 § 6); the top manager's reply is its message.

// The verdicts on a session's events that are not flat, from the `from`th on.
const ruled = (t: RouterHarness, session: string, from = 0) =>
  t.verdicts
    .slice(from)
    .filter((v) => v.session === session && v.verdict.kind !== 'flat')
    .map((v) => [v.type, v.verdict]);

const judged = new Set(['session.state', 'turn.ended']);

const kinds = (t: RouterHarness, session: string) =>
  t.verdicts.filter((v) => v.session === session && judged.has(v.type)).map((v) => v.verdict.kind);

const push = (on: readonly string[] | 'always', type: string, summary: string) => ({
  kind: 'push',
  on,
  message: { type, summary },
});

const mute = { kind: 'mute' };

// Delivers `fm`'s queued entries as a wake (§ 7), then runs its wake turn; returns where its
// verdicts start.
const woken = (t: RouterHarness, turn: Turn): number => {
  const ids = t.inbox.entries('fm', ['queued']).map((e) => e.id);
  t.wake('fm', ids);
  const from = t.verdicts.length;
  t.turn('fm', { ...turn, provenance: ['wake'] });
  return from;
};

test('a routed session never pushes itself, whatever its turn; a flat one is untouched', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['operator'], writes: [t.op('go')], replies: ['ship?'] });
  t.turn('g', { provenance: ['operator'], writes: [t.op('hi')], replies: ['x?'] });
  t.turn('f', { provenance: ['operator'], writes: [t.op('hi')], replies: ['done'] });
  expect(new Set(kinds(t, 'c'))).toEqual(new Set(['mute']));
  expect(new Set(kinds(t, 'g'))).toEqual(new Set(['mute']));
  expect(new Set(kinds(t, 'f'))).toEqual(new Set(['flat']));
});

// ADR 0061: a routed child's mute is marked, so not even its agent's push rings; the router says
// so at log time, only while routing is on.
test('a routed child is muted as one, and the router knows it only with routing on', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['operator'], writes: [t.op('hi')] });
  t.turn('fm', { provenance: ['self'] });
  expect(ruled(t, 'c')).toContainEqual(['turn.ended', { kind: 'mute', child: true }]);
  expect(ruled(t, 'fm')).toContainEqual(['session.state', mute]);
  expect(['c', 'g', 'fm', 'f'].map((s) => t.router.routedChild(s))).toEqual([
    true,
    true,
    false,
    false,
  ]);
  t.settings.setRouting(false);
  t.router.switched(false);
  expect(t.router.routedChild('c')).toBe(false);
});

// A captain's question and a top manager wake turn's, and every verdict on them.
const both = (t: RouterHarness) => {
  t.turn('c', { provenance: ['operator'], writes: [t.op('go')], replies: ['ship?'] });
  t.turn('fm', { provenance: ['wake'], replies: ['x?'] });
  return new Set([...kinds(t, 'c'), ...kinds(t, 'fm')]);
};

test('with the chain gate closed, or routing off, every event is judged flat', () => {
  const off = routerHarness();
  off.settings.setRouting(false);
  off.router.switched(false);
  expect(both(routerHarness(false))).toEqual(new Set(['flat']));
  expect(both(off)).toEqual(new Set(['flat']));
});

test("the operator's turn is flat, and a self turn pushes nothing", () => {
  const t = routerHarness();
  t.turn('fm', { provenance: ['operator'], writes: [t.op('go')], replies: ['done'] });
  const operator = ruled(t, 'fm');
  const from = t.verdicts.length;
  t.turn('fm', { provenance: ['self'], replies: ['x?'] });
  expect(operator).toEqual([]);
  expect(ruled(t, 'fm', from)).toEqual([['session.state', mute]]);
});

test('a wake turn that leaves the whole tree quiet always qualifies: everything has stopped', () => {
  const t = routerHarness();
  t.turn('g', { provenance: ['wake'] });
  const from = woken(t, { replies: ['shipped'] });
  expect(ruled(t, 'fm', from)).toEqual([
    ['turn.ended', push('always', 'notify', 'Everything has stopped. shipped')],
    ['session.state', mute],
  ]);
});

// ADR 0063 § 8: a busy tree's wake turn's end is the agent's to push, by flux_push; the box adds
// no notice of its own, a silent turn's included.
test("a busy tree's wake turn pushes nothing at its end, silent or not", () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'] });
  const from = woken(t, { replies: ['which key?'] });
  t.turn('g', { provenance: ['wake'] });
  woken(t, { replies: ['All waiting on CI.'] });
  t.turn('g', { provenance: ['wake'] });
  woken(t, {});
  expect(ruled(t, 'fm', from).filter(([type]) => type === 'turn.ended')).toEqual([
    ['turn.ended', mute],
    ['turn.ended', mute],
    ['turn.ended', mute],
  ]);
});

// ADR 0061 § 2.2: a turn in which the agent pushed itself gets no box notice at its end.
test('a wake turn that leaves the tree quiet after its agent pushed rings no everything stopped', () => {
  const t = routerHarness();
  t.turn('g', { provenance: ['wake'] });
  t.wake(
    'fm',
    t.inbox.entries('fm', ['queued']).map((e) => e.id),
  );
  const from = t.verdicts.length;
  t.turn('fm', { provenance: ['wake'], replies: ['All done here.'], end: 'open' });
  t.append('fm', 'push', { text: 'stuck on CI' });
  t.finish('fm');
  expect(ruled(t, 'fm', from).filter(([type]) => type === 'turn.ended')).toEqual([
    ['turn.ended', mute],
  ]);
});

// The tree quiet: "everything has stopped" is the one push, carrying the reply tail.
test('a silent wake turn that leaves the whole tree quiet pushes everything has stopped, once', () => {
  const t = routerHarness();
  t.turn('g', { provenance: ['wake'] });
  const from = woken(t, { replies: ['All done here.'] });
  expect(ruled(t, 'fm', from).filter(([type]) => type === 'turn.ended')).toEqual([
    ['turn.ended', push('always', 'notify', 'Everything has stopped. All done here.')],
  ]);
});

test("a relay: the operator's send comes back as today, once, from the sent session's subtree", () => {
  const t = routerHarness();
  t.setState('c2', 'running');
  t.turn('fm', { provenance: ['operator'], writes: [t.op('ask g')], end: 'open' });
  t.append('g', 'manager.acted', { actor: 'fm', action: 'send', target: 'g', detail: 'x' });
  t.finish('fm');
  t.turn('c', { provenance: [] });
  t.turn('g', { provenance: ['manager:fm'] });
  const relay = woken(t, { replies: ['done'] });
  t.turn('g', { provenance: ['wake'] });
  const next = woken(t, { replies: ['done'] });
  expect(ruled(t, 'fm', relay)[0]).toEqual([
    'turn.ended',
    push(['idle'], 'session.state', 'Agent finished'),
  ]);
  expect(ruled(t, 'fm', next)[0]).toEqual(['turn.ended', mute]);
});

test('a fault in the rule leaves the event flat', () => {
  const t = routerHarness();
  t.sessions.list = () => {
    throw new TypeError('store gone');
  };
  t.append('c', 'turn.ended', {});
  expect(t.verdicts.at(-1)?.verdict).toEqual({ kind: 'flat' });
});

const known = (event: FluxEvent): KnownEvent => {
  if (!fluxEvent.isKnown(event)) throw new TypeError(`unknown event ${event.type}`);
  return event;
};

// The rule on its own, over the harness's stores, with a tree that throws while `broken` and a
// field marshal wake turn always open.
const brittle = (t: RouterHarness) => {
  const state = { broken: false };
  const tree = () => {
    if (state.broken) throw new TypeError('store gone');
    return treeIndex(t.sessions);
  };
  const turn = {
    sources: ['wake'],
    pushed: false,
    outcome: (): undefined => {},
  };
  const marks = createRoutingMarks(openDatabase(':memory:'));
  const quiet = { held: () => false, tasks: () => false };
  const rule = phoneRule({
    inbox: t.inbox,
    now: () => 0,
    marks,
    quiet,
    tree,
    covers: () => false,
    peek: () => turn,
  });
  const event = (type: string, payload: object) =>
    known(t.log.append('fm', { type, payload } as never));
  return { state, judge: rule.judge, event };
};

test("a judgement that throws still forgets what the turn left, so its idle isn't muted", () => {
  const b = brittle(routerHarness());
  const ended = b.judge(b.event('turn.ended', {}));
  b.state.broken = true;
  expect(() => b.judge(b.event('session.state', { state: 'ended' }))).toThrow(TypeError);
  b.state.broken = false;
  expect(ended).toEqual(mute);
  expect(b.judge(b.event('session.state', { state: 'idle' }))).toEqual({ kind: 'flat' });
});
