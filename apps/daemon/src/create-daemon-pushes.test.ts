import { afterEach, expect, test } from 'vitest';

import { pushDaemonRig } from '../test/push-daemon-rig.ts';

// The push schedule (ADR 0060 § 2, ADR 0061) as the daemon wires it, under a mute so a push is
// held where the test can see it: only a notify the agent asked to push is held, one per session
// per 5 minutes; a device's write and a device showing the session drop it; and the tick runs
// from the start, sending what fell due while the daemon was down, until the stop.

const { setup, control, stop, close, device, call, untilEvent, pair } = pushDaemonRig();

afterEach(close);

const muted = (settings: { set: (patch: { mutedUntil: string }) => unknown }): void => {
  settings.set({ mutedUntil: '2999-01-01T00:00:00.000Z' });
};

// A paired device and a session, under a mute, whose agent asked to push a blocked report.
const withNeeds = async () => {
  const t = await setup(({ settings }) => {
    muted(settings);
  });
  const d = await device();
  await pair(d);
  await call(d, 'hello', { protocol: 2 });
  const { session } = (await call(d, 'sessions.create', {
    repo: t.repo,
    branch: 'flux/pushes',
    harness: 'claude',
  })) as { session: string };
  const blocked = { type: 'notify', session, level: 'blocked' } as const;
  await control({ ...blocked, summary: 'not asked' });
  expect(t.rows()).toEqual([]);
  await control({ ...blocked, summary: 'which schema?', push: true });
  expect(t.rows().map((r) => [r.session, r.step])).toEqual([[session, 'held']]);
  return { ...t, d, session, blocked };
};

test("a device's write to the session drops its waiting push", async () => {
  const { d, session, rows } = await withNeeds();
  await call(d, 'agent.send', { session, text: 'the second one' });
  expect(rows()).toEqual([]);
  await untilEvent(d, 'turn.ended');
});

test('a device showing the session drops its waiting push; another session keeps it', async () => {
  const { d, session, rows } = await withNeeds();
  await call(d, 'presence.set', { session: 'elsewhere', visible: true });
  expect(rows()).toHaveLength(1);
  await call(d, 'presence.set', { session });
  expect(rows()).toEqual([]);
});

// ADR 0061 § 1.4: under a mute a push takes no plain slot, so a later one within 5 minutes
// replaces the held one and the ring when the mute ends carries the newest text.
test('under a mute a second push replaces the held one; a local script changes nothing', async () => {
  const { rows, blocked } = await withNeeds();
  await control({ type: 'script.sessions' });
  await control({ ...blocked, summary: 'and the index?', push: true });
  expect(rows().map((r) => r.message.summary)).toEqual(['and the index?']);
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
  expect(rows()).toEqual([]);
  expect(timer).toEqual({ started: 1, stopped: 0 });
  // Stopping is idempotent, so the stop after the test is harmless.
  await stop();
  expect(timer).toEqual({ started: 1, stopped: 1 });
});

// ADR 0060 § 4: the daemon wires the schedule's urgent slot into the control socket, so a second
// urgent notify within 10 minutes is logged demoted, a plain push (ADR 0061 § 1.2): under the
// mute it is held, where an urgent one went at once and left no row.
test("a session's second urgent notify within its limit is demoted to a plain push", async () => {
  const t = await setup(({ settings }) => {
    muted(settings);
  });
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
  expect(t.rows().map((r) => [r.message.summary, r.step])).toEqual([['still down', 'held']]);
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
