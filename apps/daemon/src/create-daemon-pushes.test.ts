import { afterEach, expect, test } from 'vitest';

import { pushDaemonRig } from '../test/push-daemon-rig.ts';

// The push schedule (ADR 0060 § 2) as the daemon wires it: a device's write and a device showing
// the session drop its waiting pushes, a local script makes the operator active, and the tick
// runs from the start, sending what fell due while the daemon was down, until the stop.

const { setup, control, stop, close, device, call, untilEvent, pair } = pushDaemonRig();

afterEach(close);

// A paired device and a session with a "needs you" push from its agent: the operator being
// inactive, the push went at once and its reminder waits.
const withNeeds = async () => {
  const t = await setup();
  const d = await device();
  await pair(d);
  await call(d, 'hello', { protocol: 2 });
  const { session } = (await call(d, 'sessions.create', {
    repo: t.repo,
    branch: 'flux/pushes',
    harness: 'claude',
  })) as { session: string };
  await control({ type: 'notify', session, level: 'blocked', summary: 'which schema?' });
  expect(t.rows().map((r) => [r.session, r.step])).toEqual([[session, 'reminder']]);
  return { ...t, d, session };
};

test("a device's write to the session drops its waiting push", async () => {
  const { d, session, rows } = await withNeeds();
  await call(d, 'agent.send', { session, text: 'the second one' });
  expect(rows()).toEqual([]);
  await untilEvent(d, 'turn.ended');
});

test('a device showing the session drops its waiting push; another session keeps it', async () => {
  const { d, session, rows } = await withNeeds();
  await call(d, 'presence.set', { session: 'elsewhere' });
  expect(rows()).toHaveLength(1);
  await call(d, 'presence.set', { session });
  expect(rows()).toEqual([]);
});

test('a local script makes the operator active, so a "needs you" push is held', async () => {
  const { session, rows } = await withNeeds();
  await control({ type: 'script.sessions' });
  await control({ type: 'notify', session, level: 'blocked', summary: 'and the index?' });
  expect(rows().map((r) => [r.message.summary, r.step])).toEqual([
    ['and the index?', 'push'],
    ['which schema?', 'reminder'],
  ]);
});

test('a push due while the daemon was down goes at start; the stop stops the tick', async () => {
  const { rows, timer } = await setup(({ push }) => {
    push.pending.put({
      session: 's1',
      seq: 4,
      cls: 'needs',
      // Long past, as after a daemon down for days.
      arrived: 1,
      due: 1,
      step: 'push',
      message: { session: 's1', type: 'notify', summary: 'which schema?' },
    });
  });
  expect(rows().map((r) => r.step)).toEqual(['reminder']);
  expect(timer).toEqual({ started: 1, stopped: 0 });
  // Stopping is idempotent, so the stop after the test is harmless.
  await stop();
  expect(timer).toEqual({ started: 1, stopped: 1 });
});

// ADR 0060 § 4: the daemon wires the schedule's urgent slot into the control socket, so a second
// urgent notify within 10 minutes is logged demoted and judged "needs you": the operator being
// inactive, it goes at once and its reminder waits, where an urgent one leaves no row.
test("a session's second urgent notify within its limit is demoted to needs you", async () => {
  const t = await setup();
  const d = await device();
  await pair(d);
  await call(d, 'hello', { protocol: 2 });
  const { session } = (await call(d, 'sessions.create', {
    repo: t.repo,
    branch: 'flux/urgent',
    harness: 'claude',
  })) as { session: string };
  const urgent = { type: 'notify', session, level: 'blocked', urgent: true } as const;
  await control({ ...urgent, summary: 'prod down' });
  expect(t.rows()).toEqual([]);
  await control({ ...urgent, summary: 'still down' });
  expect(t.rows().map((r) => [r.message.summary, r.step])).toEqual([['still down', 'reminder']]);
});

// The box's own pushes go through the schedule too (box-push.ts): a start's `restarted` push for a
// write the last daemon held, under a mute, waits for the mute to end, keyed as a box push.
test("the box's own push waits out a mute like any other", async () => {
  const { rows } = await setup(({ settings, held }) => {
    settings.set({ mutedUntil: '2999-01-01T00:00:00.000Z' });
    held.hold('s1', {
      seq: 1,
      sender: { kind: 'operator' },
      kind: 'write',
      prompt: 'x',
      files: [],
    });
  });
  expect(rows().map((r) => [r.session, r.seq, r.message.type, r.step])).toEqual([
    ['s1', -1, 'restarted', 'held'],
  ]);
});
