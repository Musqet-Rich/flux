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

// The write's own turn may open before its echo: a turn opening does not show the write read, so
// the stop still waits for the echo rather than risk stopping a turn of Claude's own with it unread.
test('a stop sent once the turn opens but before the echo waits for the echo', async () => {
  const s = stub();
  const rig = await rigWith([s]);
  await send(rig, 'go');
  s.say(lines.init);
  s.say(lines.requesting);
  await flushed(rig, s);
  rig.supervisor.interrupt();
  expect(s.stops).toBe(0);
  s.say(echoOf('go'));
  await until(() => s.stops === 1);
});

// Neither a write sent before the held one nor one never sent shows the held write read.
test("an earlier or unknown write's echo does not release the stop", async () => {
  const { s, rig } = await heldOverOwnTurn();
  s.say(echoOf('warm'));
  s.say(echoOf('something else'));
  await flushed(rig, s);
  expect(s.stops).toBe(0);
  s.say(echoOf('go'));
  await until(() => s.stops === 1);
});

// Claude echoes no slash command: its turn opening is what releases the stop, as for a harness
// with no echo, and once open it stops at once.
test('a slash command held before its turn opens is stopped as it opens', async () => {
  const s = stub();
  const rig = await rigWith([s]);
  await send(rig, '/compact');
  rig.supervisor.interrupt();
  expect(s.stops).toBe(0);
  await runs(rig, s);
  expect(s.stops).toBe(1);
});

test("a slash command's open turn is stopped at once", async () => {
  const s = stub();
  const rig = await rigWith([s]);
  await send(rig, '/compact');
  s.begin();
  await flushed(rig, s);
  rig.supervisor.interrupt();
  expect(s.stops).toBe(1);
});

// Its turn ends unopened: the stop was for that turn, so the next write starts clear of it (a
// stale hold would make this interrupt a second one, sent at once).
test("a slash command's stop is dropped when its turn ends unopened", async () => {
  const s = stub();
  const rig = await rigWith([s]);
  await send(rig, '/model opus');
  rig.supervisor.interrupt();
  s.finish();
  await until(() => idles(rig) === 1);
  await send(rig, 'next');
  rig.supervisor.interrupt();
  expect(s.stops).toBe(0);
  await runs(rig, s);
  expect(s.stops).toBe(1);
});

// The stop was never sent, so the process ending is a crash, not the operator's interrupt.
test('a crash while a stop waits for its echo is a crash', async () => {
  const s = stub();
  const rig = await rigWith([s]);
  await send(rig, 'go');
  rig.supervisor.interrupt();
  s.exit();
  await until(() => rig.supervisor.state() === 'ended');
  expect([s.stops, rig.exits]).toEqual([0, [false]]);
});

test('a second interrupt while the stop waits for its echo, the turn open, stops at once', async () => {
  const s = stub();
  const rig = await rigWith([s]);
  await send(rig, 'go');
  s.say(lines.init);
  s.say(lines.requesting);
  await flushed(rig, s);
  rig.supervisor.interrupt();
  expect(s.stops).toBe(0);
  rig.supervisor.interrupt();
  expect(s.stops).toBe(1);
});

// Claude reads its writes in order: the echo of one sent after the held write shows the held one
// read, even if its own echo never came, so the stop goes then rather than at the grace's end,
// where it would stop whatever turn runs by that time.
test("a later write's echo releases a stop whose own echo never came", async () => {
  const { s, rig } = await heldOverOwnTurn();
  await send(rig, 'then');
  s.say(echoOf('then'));
  await flushed(rig, s);
  expect(s.stops).toBe(1);
});
