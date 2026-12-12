import { expect, test } from 'vitest';

import { interruptStub } from '../test/interrupt-stub.ts';

// The operator's interrupt between a write and the harness opening its turn (architecture.md §
// Harness traps, ADR 0062 § 1). Stopped there, a harness that has not read the write yet loses it,
// while one stopped a moment later keeps it in its history: which one the operator got was a race.
// The stubs (test/interrupt-stub.ts) are a Claude that echoes its writes and a pi that does not;
// Claude's own cases are in create-session-supervisor-interrupt-claude.test.ts.

const { stub, rigWith, until, idles, runs, flushed } = interruptStub;
type Stub = ReturnType<typeof stub>;
type Rig = Awaited<ReturnType<typeof rigWith>>;

const send = (rig: Rig, text: string): Promise<number> =>
  rig.supervisor.send(text, [], [], null, [], 'operator');

// The turn's first line has been handled once its agent session id is stored.
const opened = async (rig: Rig, s: Stub): Promise<void> => {
  s.begin();
  await until(() => rig.agentSessionId() !== null);
};

test('an interrupt before the turn opens waits for it, so the write is in the history', async () => {
  const s = stub();
  const rig = await rigWith([s]);
  await send(rig, 'go');
  rig.supervisor.interrupt();
  expect(s.stops).toBe(0);
  await runs(rig, s);
  expect([s.stops, s.taken.length]).toEqual([1, 1]);
  await until(() => rig.supervisor.state() === 'ended');
});

test('a turn that never opens is stopped once the grace runs out', async () => {
  const s = stub();
  const rig = await rigWith([s], 20);
  await send(rig, 'go');
  rig.supervisor.interrupt();
  await until(() => rig.supervisor.state() === 'ended');
  expect([s.stops, s.taken.length]).toEqual([1, 0]);
});

test('a second interrupt stops at once', async () => {
  const s = stub();
  const rig = await rigWith([s]);
  await send(rig, 'go');
  rig.supervisor.interrupt();
  rig.supervisor.interrupt();
  expect(s.stops).toBe(1);
  await until(() => rig.supervisor.state() === 'ended');
});

test('an interrupt once the turn has opened and read its write stops at once', async () => {
  const s = stub();
  const rig = await rigWith([s]);
  await send(rig, 'go');
  s.begin();
  await flushed(rig, s);
  rig.supervisor.interrupt();
  expect(s.stops).toBe(1);
  await until(() => rig.supervisor.state() === 'ended');
});

test('a second interrupt that lands before an in-place run streams stops it as it opens', async () => {
  const s = stub('pi');
  const rig = await rigWith([s]);
  await send(rig, 'go');
  rig.supervisor.interrupt();
  rig.supervisor.interrupt();
  expect([s.stops, s.stoppedOpen]).toEqual([1, 0]);
  await opened(rig, s);
  expect([s.stops, s.stoppedOpen]).toEqual([2, 1]);
});

test('a grace that runs out before an in-place run streams stops it as it opens', async () => {
  const s = stub('pi');
  const rig = await rigWith([s], 20);
  await send(rig, 'go');
  rig.supervisor.interrupt();
  await until(() => s.stops === 1);
  expect(s.stoppedOpen).toBe(0);
  await opened(rig, s);
  expect([s.stops, s.stoppedOpen]).toEqual([2, 1]);
});

// A held stop belongs to the process it was for: the next agent's turn is not stopped by it, even
// for a write with the same text.
const respawned = async (first: Stub, hold: (rig: Rig) => void): Promise<Stub> => {
  const second = stub(first.kind);
  const rig = await rigWith([first, second]);
  await send(rig, 'go');
  hold(rig);
  first.exit();
  await until(() => rig.supervisor.state() === 'ended');
  await send(rig, 'go');
  expect(rig.spawns).toHaveLength(2);
  await runs(rig, second);
  return second;
};

test('a stop waiting for a turn is dropped when the agent exits first', async () => {
  const second = await respawned(stub(), (rig) => {
    rig.supervisor.interrupt();
  });
  expect(second.stops).toBe(0);
});

test('a stop to repeat on open is dropped when the agent exits first', async () => {
  const second = await respawned(stub('pi'), (rig) => {
    rig.supervisor.interrupt();
    rig.supervisor.interrupt();
  });
  expect(second.stops).toBe(0);
});

// With no echo to tie a stop to its write, a turn ending before it opened drops the stop it held.
test('with no echo, a stop waiting for a turn that ends unopened does not stop the next write', async () => {
  const s = stub('pi');
  const rig = await rigWith([s]);
  await send(rig, 'go');
  rig.supervisor.interrupt();
  s.finish();
  await until(() => idles(rig) === 1);
  await send(rig, 'again');
  await runs(rig, s);
  expect(s.stops).toBe(0);
});

test('with no echo, an early stop on a turn that ends unopened does not stop the next write', async () => {
  const s = stub('pi');
  const rig = await rigWith([s], 20);
  await send(rig, 'go');
  rig.supervisor.interrupt();
  await until(() => s.stops === 1);
  s.finish();
  await until(() => idles(rig) === 1);
  await send(rig, 'again');
  await runs(rig, s);
  expect(s.stops).toBe(1);
});

test('with no echo, a stop dropped at a turn end does not stop a turn the harness starts', async () => {
  const s = stub('pi');
  const rig = await rigWith([s]);
  await send(rig, 'go');
  rig.supervisor.interrupt();
  s.finish();
  await until(() => idles(rig) === 1);
  await runs(rig, s);
  expect(s.stops).toBe(0);
});

// The stop was never sent, so the process ending later is a crash, not the operator's interrupt.
test('a stop dropped unsent leaves the next exit a crash', async () => {
  const s = stub('pi');
  const rig = await rigWith([s]);
  await send(rig, 'go');
  rig.supervisor.interrupt();
  s.finish();
  await until(() => idles(rig) === 1);
  s.exit();
  await until(() => rig.supervisor.state() === 'ended');
  expect([s.stops, rig.exits]).toEqual([0, [false]]);
});
