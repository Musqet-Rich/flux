import { expect, test } from 'vitest';

import { interruptStub } from '../test/interrupt-stub.ts';

// Claude says when it has read a write (its echo), so a stop held for the write waits for that,
// not for whichever turn opens or ends next (ADR 0062 § 1). Each case has a turn Claude started
// itself open while the session still shows idle (a hook's, say), when the operator writes and
// interrupts: that turn may say more, or end, before the write is read.

const { stub, rigWith, until, idles, runs, flushed, echoOf, lines } = interruptStub;
type Rig = Awaited<ReturnType<typeof rigWith>>;

const send = (rig: Rig, text: string): Promise<number> =>
  rig.supervisor.send(text, [], [], null, [], 'operator');

// A warm-up turn, then one Claude starts itself, open and idle, then the operator's write and
// interrupt.
const heldOverOwnTurn = async () => {
  const s = stub();
  const rig = await rigWith([s]);
  await send(rig, 'warm');
  await runs(rig, s);
  await flushed(rig, s);
  expect(rig.supervisor.state()).toBe('idle');
  await send(rig, 'go');
  rig.supervisor.interrupt();
  return { s, rig };
};

test("another turn's opening lines do not release the stop; the write's echo does", async () => {
  const { s, rig } = await heldOverOwnTurn();
  s.say(lines.requesting);
  await flushed(rig, s);
  expect(s.stops).toBe(0);
  s.say(echoOf('go'));
  await until(() => s.stops === 1);
});

// The write folded into the turn already running: the stop ends that turn, which carries it.
test('a write echoed inside the running turn stops that turn', async () => {
  const { s, rig } = await heldOverOwnTurn();
  s.say(echoOf('go'));
  s.finish();
  await until(() => idles(rig) === 2);
  expect(s.stops).toBe(1);
});

test("a stop for a write Claude has not read outlives another turn's end, and stops its own", async () => {
  const { s, rig } = await heldOverOwnTurn();
  s.finish();
  await until(() => idles(rig) === 2);
  expect(s.stops).toBe(0);
  await runs(rig, s);
  expect([s.stops, s.taken]).toEqual([1, ['warm', 'go']]);
});

// A write sent between the other turn's end and the held write's turn does not take the stop.
test('a write sent before the held write is read leaves its stop in place', async () => {
  const { s, rig } = await heldOverOwnTurn();
  s.finish();
  await until(() => idles(rig) === 2);
  await send(rig, 'again');
  await runs(rig, s);
  expect([s.stops, s.taken]).toEqual([1, ['warm', 'go', 'again']]);
});
