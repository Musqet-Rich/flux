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
// stores. Tree: fm > g, g2; g > c, c2, o; f flat.

const report = (needs: string) => `status: s / needs: ${needs} / next: n`;
const note = (level: 'info' | 'done' | 'blocked', needs = 'none') => ({
  level,
  summary: report(needs),
});

// The verdicts on a session's events that are not flat, from the `from`th on.
const ruled = (t: RouterHarness, session: string, from = 0) =>
  t.verdicts
    .slice(from)
    .filter((v) => v.session === session && v.verdict.kind !== 'flat')
    .map((v) => [v.type, v.verdict]);

const judged = new Set(['ask', 'notify', 'session.state', 'turn.ended']);

const kinds = (t: RouterHarness, session: string) =>
  t.verdicts.filter((v) => v.session === session && judged.has(v.type)).map((v) => v.verdict.kind);

const push = (on: readonly string[] | 'always', type: string, summary: string) => ({
  kind: 'push',
  on,
  message: { type, summary },
});

const mute = { kind: 'mute' };

const ask = (t: RouterHarness, session: string): void => {
  t.turn(session, { provenance: ['operator'], writes: [t.op('go')], end: 'open' });
  t.append(session, 'ask', { askId: `k-${session}`, question: 'ship?', timeoutAt: 'x' });
};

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
  ask(t, 'c');
  t.append('c', 'notify', note('done'));
  t.finish('c');
  t.turn('g', { provenance: ['operator'], writes: [t.op('hi')], notifies: [note('blocked', 'x')] });
  t.turn('f', { provenance: ['operator'], writes: [t.op('hi')], notifies: [note('done')] });
  expect(new Set(kinds(t, 'c'))).toEqual(new Set(['mute']));
  expect(new Set(kinds(t, 'g'))).toEqual(new Set(['mute']));
  expect(new Set(kinds(t, 'f'))).toEqual(new Set(['flat']));
});

// ADR 0061: a routed child's mute is marked, so not even its agent's push rings; the router says
// so at log time, only while routing is on.
test('a routed child is muted as one, and the router knows it only with routing on', () => {
  const t = routerHarness();
  t.turn('c', { provenance: ['operator'], writes: [t.op('hi')], notifies: [note('done')] });
  t.turn('fm', { provenance: ['self'], notifies: [note('done')] });
  expect(ruled(t, 'c')).toContainEqual(['notify', { kind: 'mute', child: true }]);
  expect(ruled(t, 'fm')).toContainEqual(['notify', mute]);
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

// A captain's ask and a field marshal wake turn's question, and every verdict on them.
const both = (t: RouterHarness) => {
  ask(t, 'c');
  t.finish('c');
  t.turn('fm', { provenance: ['wake'], notifies: [note('blocked', 'x')] });
  return new Set([...kinds(t, 'c'), ...kinds(t, 'fm')]);
};

test('with the chain gate closed, or routing off, every event is judged flat', () => {
  const off = routerHarness();
  off.settings.setRouting(false);
  off.router.switched(false);
  expect(both(routerHarness(false))).toEqual(new Set(['flat']));
  expect(both(off)).toEqual(new Set(['flat']));
});

// ADR 0061: a question or a report with a needs: is the agent's to push; off the operator's turn
// the field marshal's notify pushes nothing by itself.
test("the field marshal's own notifies push nothing by themselves off the operator's turn", () => {
  const t = routerHarness();
  const notifies = [note('done'), note('blocked', 'merge?'), note('info', 'still merge?')];
  t.turn('fm', { notifies });
  t.turn('fm', { notifies: [note('info', 'merge, really?'), note('done', 'deploy?')] });
  expect(ruled(t, 'fm')).toEqual([
    ['notify', mute],
    ['notify', mute],
    ['notify', mute],
    ['notify', mute],
    ['notify', mute],
  ]);
});

test("the operator's turn is flat, and a self turn pushes nothing", () => {
  const t = routerHarness();
  t.turn('fm', { provenance: ['operator'], writes: [t.op('go')], notifies: [note('done')] });
  const operator = ruled(t, 'fm');
  const from = t.verdicts.length;
  t.turn('fm', { provenance: ['self'], notifies: [note('blocked', 'x')] });
  expect(operator).toEqual([]);
  expect(ruled(t, 'fm', from)).toEqual([
    ['notify', mute],
    ['session.state', mute],
  ]);
});

test('a wake turn that leaves the whole tree quiet always qualifies: everything has stopped', () => {
  const t = routerHarness();
  t.turn('g', { provenance: ['wake'], notifies: [note('done')] });
  const from = woken(t, { notifies: [note('info')] });
  const summary = `Everything has stopped. ${report('none')}`;
  expect(ruled(t, 'fm', from)).toEqual([
    ['notify', mute],
    ['turn.ended', push('always', 'notify', summary)],
    ['session.state', mute],
  ]);
});

// ADR 0061: a busy tree's wake turn's question or report is the agent's to push; a waking turn
// that ends with neither pushes its reply tail, a notice of the box's own (§ 2.2).
test("a busy tree's wake turn pushes only its silence: no report and no question", () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [note('blocked', 'which key?')] });
  const asked = woken(t, { notifies: [note('blocked', 'which key?')] });
  t.turn('g', { provenance: ['wake'], notifies: [note('info')] });
  const silent = woken(t, { replies: ['All waiting on CI.'] });
  t.turn('g', { provenance: ['wake'], notifies: [note('info')] });
  const quiet = woken(t, { notifies: [note('info')] });
  expect(ruled(t, 'fm', asked)[1]).toEqual(['turn.ended', mute]);
  expect(ruled(t, 'fm', silent)[0]).toEqual([
    'turn.ended',
    push('always', 'notify', 'All waiting on CI.'),
  ]);
  expect(ruled(t, 'fm', quiet)[1]).toEqual(['turn.ended', mute]);
});

// A report alone, or a question alone in the reply, is the agent's to push: no silence notice.
test("a waking turn's report, or its trailing question, keeps the silence notice back", () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [note('info')] });
  const reported = woken(t, { notifies: [note('done', 'review the diff')] });
  t.turn('g', { provenance: ['wake'], notifies: [note('info')] });
  const asked = woken(t, { replies: ['Shall I merge it now?'] });
  const ends = (from: number) => ruled(t, 'fm', from).filter(([type]) => type === 'turn.ended');
  expect([ends(reported)[0], ends(asked)[0]]).toEqual([
    ['turn.ended', mute],
    ['turn.ended', mute],
  ]);
});

// ADR 0061 § 2.2: a turn in which the agent pushed itself gets no box notice at its end.
const pushedInfo = { level: 'info', summary: 'stuck on CI', push: true } as ReturnType<typeof note>;

test('a silent waking turn whose agent pushed itself gets no silence notice', () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [note('info')] });
  const from = woken(t, { notifies: [pushedInfo], replies: ['All waiting on CI.'] });
  expect(ruled(t, 'fm', from).filter(([type]) => type === 'turn.ended')).toEqual([
    ['turn.ended', mute],
  ]);
});

test('a wake turn that leaves the tree quiet after its agent pushed rings no everything stopped', () => {
  const t = routerHarness();
  t.turn('g', { provenance: ['wake'], notifies: [note('info')] });
  const from = woken(t, { notifies: [pushedInfo], replies: ['All done here.'] });
  expect(ruled(t, 'fm', from).filter(([type]) => type === 'turn.ended')).toEqual([
    ['turn.ended', mute],
  ]);
});

// The tree quiet too: "everything has stopped" is the one push, never doubled with the silence.
test('a silent wake turn that leaves the whole tree quiet pushes everything has stopped, once', () => {
  const t = routerHarness();
  t.turn('g', { provenance: ['wake'], notifies: [note('info')] });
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
  t.turn('c', { provenance: [], notifies: [note('done')] });
  t.turn('g', { provenance: ['manager:fm'], notifies: [note('done')] });
  const relay = woken(t, { notifies: [note('done', 'none')] });
  t.turn('g', { provenance: ['wake'], notifies: [note('done')] });
  const next = woken(t, { notifies: [note('done', 'none')] });
  expect(ruled(t, 'fm', relay)[1]).toEqual([
    'turn.ended',
    push(['done'], 'notify', report('none')),
  ]);
  expect(ruled(t, 'fm', next)[1]).toEqual(['turn.ended', mute]);
});

test('a fault in the rule leaves the event flat', () => {
  const t = routerHarness();
  t.sessions.list = () => {
    throw new TypeError('store gone');
  };
  t.append('c', 'notify', note('done'));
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
    notifies: [],
    pushed: false,
    asks: false,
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

test("the field marshal's wake turn paused to compact pushes nothing at its end (ADR 0055)", () => {
  const t = routerHarness();
  t.setState('c', 'running');
  t.turn('g', { provenance: ['wake'], notifies: [note('info')] });
  const from = woken(t, { replies: ['Compacting now.'], end: 'open' });
  t.self('/compact keep the plan')('fm');
  t.finish('fm');
  expect(ruled(t, 'fm', from).filter(([type]) => type === 'turn.ended')).toEqual([
    ['turn.ended', mute],
  ]);
});
