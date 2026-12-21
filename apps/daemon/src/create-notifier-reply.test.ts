import type { FluxEvent, KnownEvent } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { routerHarness } from '../test/router-harness.ts';
import type { RouterHarness } from '../test/router-harness.ts';
import { createDeviceStore } from './create-device-store.ts';
import type { NotifyKind } from './create-notifier.ts';
import { createNotifier } from './create-notifier.ts';
import { createPushStore } from './create-push-store.ts';
import { openDatabase } from './open-database.ts';
import type { PhoneRule } from './routing/phone-verdict.ts';

// ADR 0049 through the notifier: an operator turn's reply is its status. The stamp is the push
// decision (ADR 0042 § 13), so the alerts a run of events gets are the pushes it makes. Whether a
// turn answers the operator is read from its last `turn.started` as each event is judged, as the
// supervisor's live sources would say.

const event = (type: FluxEvent['type'], payload: unknown, session = 's1'): FluxEvent =>
  // The notifier only reads type, session, parent and payload; the envelope is otherwise irrelevant.
  ({ seq: 1, ts: '2026-01-01T00:00:00Z', session, type, payload });

interface Setup {
  muted?: NotifyKind[];
  rule?: PhoneRule;
  viewing?: string[];
}

// The number of `events` that pushed, judged in order.
const pushes = async (s: Setup, events: readonly FluxEvent[]): Promise<number> => {
  const db = openDatabase(':memory:');
  await createDeviceStore({ db }).identity();
  const sources = new Map<string, readonly string[]>();
  const notifier = await createNotifier({
    push: createPushStore(db),
    subject: 'mailto:ops@example.com',
    enabled: (kind) => !(s.muted ?? []).includes(kind),
    answering: (session) => sources.get(session)?.includes('operator') === true,
    viewing: (session) => (s.viewing ?? []).includes(session),
    ...(s.rule === undefined ? {} : { rule: s.rule }),
  });
  const judged = events.map((e) => {
    if (fluxEvent.isKnown(e) && e.type === 'turn.started') {
      sources.set(e.session, e.payload.provenance ?? []);
    }
    return notifier.notify(e);
  });
  await Promise.all(judged.map(async (j) => j.sent));
  return judged.filter((j) => j.alert).length;
};

// One turn with these sources: running, its events, its end, idle.
const turn = (provenance: string[], middle: FluxEvent[]): FluxEvent[] => [
  event('session.state', { state: 'running' }),
  event('turn.started', { provenance }),
  ...middle,
  event('turn.ended', {}),
  event('session.state', { state: 'idle' }),
];

const said = (text: string) => event('msg.assistant', { text });
const done = event('notify', { level: 'done', summary: 'status: merged / needs: none / next: -' });
const op = ['operator'];
const noIdle = { muted: ['idle' as const] };

test('an operator turn with no notify pushes once, at its idle, under notifyOnDone', async () => {
  expect(await pushes(noIdle, turn(op, [said('Merged #12; CI is green.')]))).toBe(1);
  expect(await pushes({ muted: ['idle', 'done'] }, turn(op, [said('Merged.')]))).toBe(0);
});

test("with notifyOnDone off, the idle push is today's, under notifyOnIdle", async () => {
  expect(await pushes({ muted: ['done'] }, turn(op, [said('Merged.')]))).toBe(1);
});

// ADR 0063 § 2: an older build's notify is not pushed, and a turn that sent one still reported,
// so its reply is not pushed at the idle either.
test('an older done notify pushes nothing, and its turn’s reply is not pushed at the idle', async () => {
  expect(await pushes(noIdle, turn(op, [done, said('Done.')]))).toBe(0);
  expect(await pushes(noIdle, turn(op, [done, said('Done. Deploy too?')]))).toBe(0);
});

test('a reply ending on a question is not pushed; its idle is judged as today', async () => {
  const asking = [said('Two options.\nMerge now or wait for Ben?')];
  expect(await pushes(noIdle, turn(op, asking))).toBe(0);
  expect(await pushes({ muted: ['done'] }, turn(op, asking))).toBe(1);
});

test('a wake, manager or self-started turn gets no reply push', async () => {
  const counts = [['wake'], ['manager:m'], [], ['self']].map(async (sources) =>
    pushes(noIdle, turn(sources, [said('Finished?')])),
  );
  expect(await Promise.all(counts)).toEqual([0, 0, 0, 0]);
});

test('no reply push while a device shows the session; the idle is judged as today', async () => {
  expect(await pushes({ ...noIdle, viewing: ['s1'] }, turn(op, [said('Merged.')]))).toBe(0);
  expect(await pushes({ viewing: ['s1'] }, turn(op, [said('Merged.')]))).toBe(1);
  expect(await pushes({ ...noIdle, viewing: ['s2'] }, turn(op, [said('Merged.')]))).toBe(1);
});

// Critic B1: a nudge sequence's `{self}` turn after the operator's, with no idle between.
test("a nudge sequence's own turn before the idle keeps the reply", async () => {
  const operatorTurn = turn(op, [said('Merged.')]).slice(0, -1);
  const selfTurn = turn(['self'], [said('Compacted.')]).slice(1);
  expect(await pushes(noIdle, [...operatorTurn, ...selfTurn])).toBe(1);
});

// The real phone rule (routing/phone-rule.ts) over the harness's tree, its verdicts replayed in
// the order the router judged them, as the daemon's emitter does.
const replayed = async (t: RouterHarness, session: string): Promise<number> => {
  const known = t.emitted.filter((e): e is KnownEvent => fluxEvent.isKnown(e));
  const verdictOf = new Map(known.map((e, i) => [e, t.verdicts[i]?.verdict]));
  const rule: PhoneRule = (e) => verdictOf.get(e) ?? { kind: 'flat' };
  return pushes(
    { ...noIdle, rule },
    known.filter((e) => e.session === session),
  );
};

test("the field marshal's operator turn pushes its reply at the idle the rule left flat", async () => {
  const t = routerHarness();
  t.turn('fm', { provenance: op, writes: [t.op('merge it')], replies: ['Merged.'] });
  expect(await replayed(t, 'fm')).toBe(1);
});

test("the field marshal's reply survives an auto-compaction's turn, whose idle the rule mutes", async () => {
  const t = routerHarness();
  t.turn('fm', { provenance: op, writes: [t.op('merge it')], replies: ['Merged.'], end: 'open' });
  t.append('fm', 'turn.ended', {});
  t.turn('fm', { provenance: ['self'], replies: ['Compacted.'] });
  expect(t.verdicts.findLast((v) => v.session === 'fm')?.verdict).toEqual({ kind: 'mute' });
  expect(await replayed(t, 'fm')).toBe(1);
});

test('a wake turn the operator joined pushes its reply once', async () => {
  const t = routerHarness();
  t.turn('fm', {
    provenance: ['wake', 'operator'],
    writes: [t.op('and?')],
    replies: ['All quiet.'],
  });
  expect(await replayed(t, 'fm')).toBe(1);
});

test("a routed child's operator turn stays silent: only its manager tells the operator (§ 22)", async () => {
  const t = routerHarness();
  t.turn('c', { provenance: op, writes: [t.op('merge it')], replies: ['Merged. Deploy?'] });
  expect(await replayed(t, 'c')).toBe(0);
});
