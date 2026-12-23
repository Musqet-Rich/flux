import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, expect, test } from 'vitest';

import type { PushMessage } from './create-notifier.ts';
import type { Services } from './open-services.ts';
import { openServices } from './open-services.ts';
import { selfUpdateMarker } from './self-update-marker.ts';

// A start's settling in the order the daemon runs it (`Services.settle`, ADR 0017, ADR 0042 §§ 12,
// 20), over a real data directory with the chain gate open: settling reads the self-update marker
// and holds back its held-write push, then the restart runs and sends one push, all before the
// daemon resumes `settled.resume`. A manager `m` with a Builder `c` had a wake carrying `e1` in
// flight, its text held by a nudge sequence, and the operator's write to `c` held too.

const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

const send = (): Promise<number> => Promise.resolve(0);

const base = { repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' as const };

const hold = (s: Services, session: string, sender: { kind: 'wake' | 'operator' }) => {
  const seq = s.log.append(session, {
    type: 'msg.user',
    payload: { text: 'x', deferred: true },
  }).seq;
  s.held.hold(session, { seq, sender, kind: 'write', prompt: 'x', files: [] });
  s.held.setSequence(session, { phase: 'deliver', landed: true });
  return seq;
};

const stopped = async (
  chainGate = true,
): Promise<{ s: Services; dataDir: string; wakeSeq: number }> => {
  const dataDir = await mkdtemp(join(tmpdir(), 'flux-start-'));
  dirs.push(dataDir);
  const s = openServices({ dataDir, claudeDir: dataDir, reposDir: '/r' });
  s.sessions.create({
    ...base,
    session: 'm',
    title: 'Manager',
    worktree: '/w/m',
    manager: true,
    chain: true,
  });
  s.sessions.create({ ...base, session: 'c', title: 'Builder', worktree: '/w/c', parent: 'm' });
  s.inbox.add(
    { id: 'e1', manager: 'm', child: 'c', kind: 'done', waking: true, text: 'x' },
    () => {},
  );
  const wake = { entries: ['e1'], superseded: [] };
  s.inbox.start('m', ['e1'], () => s.log.append('m', { type: 'wake', payload: wake }).seq);
  const wakeSeq = hold(s, 'm', { kind: 'wake' });
  hold(s, 'c', { kind: 'operator' });
  const target = { send, state: () => 'idle' as const, unconsumed: () => false };
  s.delivery.connect({ emit: () => {}, supervisor: () => target, chainGate });
  return { s, dataDir, wakeSeq };
};

const settle = (s: Services) => {
  const pushes: PushMessage[] = [];
  const settled = s.settle((message) => {
    pushes.push(message);
    return Promise.resolve();
  });
  return { settled, pushes, e1: s.inbox.find('m', 'e1') };
};

const dropped = (s: Services, session: string) =>
  s.log
    .read(session, 0)
    .events.filter((e) => e.type === 'write.dropped')
    .map((e) => e.payload);

test('after a self-update the held wake is dropped, so its entry goes again only once', async () => {
  const { s, dataDir, wakeSeq } = await stopped();
  selfUpdateMarker.write(dataDir, new Date());
  const { settled, pushes, e1 } = settle(s);
  expect(settled.selfUpdate).toBe(true);
  expect(dropped(s, 'm')).toEqual([{ seq: wakeSeq, by: 'wake', reason: 'daemon restarted' }]);
  expect(s.held.held('m')).toEqual([]);
  expect(s.held.held('c')).toHaveLength(1);
  expect(settled.resume?.toSorted()).toEqual(['c', 'm']);
  expect([e1?.state, e1?.failures]).toEqual(['queued', 1]);
  expect(pushes).toEqual([]);
  expect(s.pause.paused()).toBe(false);
  s.close();
});

test('after any other start the held-write push is kept back and sent once, within the restart’s', async () => {
  const { s } = await stopped();
  const { settled, pushes } = settle(s);
  expect(settled.selfUpdate).toBe(false);
  expect(settled.updated).toBeUndefined();
  expect(settled.resume).toEqual([]);
  expect(pushes).toHaveLength(1);
  expect(pushes[0]?.summary).toMatch(
    /^Flux restarted; these held messages were not delivered: .* 1 waking entry waits until you send to a manager\.$/u,
  );
  expect(s.pause.paused()).toBe(true);
  s.close();
});

// ADR 0048: the sessions the update stopped come out of settling for the start to tell, alongside
// ADR 0042's held writes, which are still delivered.
test('after a graceful self-update settling hands on the sessions it stopped', async () => {
  const { s, dataDir } = await stopped();
  const stoppedSessions = [
    {
      session: 'c',
      tasks: [{ description: 'dev server' }],
      idle: false,
      running: false,
    },
  ];
  const record = { from: '1.5.0', to: '1.6.0', sessions: stoppedSessions };
  selfUpdateMarker.write(dataDir, new Date(), record);
  const { settled } = settle(s);
  expect(settled.selfUpdate).toBe(true);
  expect(settled.updated).toEqual(record);
  expect(settled.resume?.toSorted()).toEqual(['c', 'm']);
  s.close();
});

test('with the chain gate closed a self-update delivers the held wake as before', async () => {
  const { s, dataDir } = await stopped(false);
  selfUpdateMarker.write(dataDir, new Date());
  const { settled, e1 } = settle(s);
  expect(dropped(s, 'm')).toEqual([]);
  expect(s.held.held('m')).toHaveLength(1);
  expect(settled.resume?.toSorted()).toEqual(['c', 'm']);
  expect(e1?.state).toBe('in_flight');
  s.close();
});

const record = (session: string) => [{ session, tasks: [], idle: false, running: true }];

test('a fresh marker’s own record wins over a stop record an older version never read', async () => {
  const { s, dataDir } = await stopped();
  selfUpdateMarker.writeStop(dataDir, new Date('2026-11-30T10:00:00Z'), record('m'));
  selfUpdateMarker.write(dataDir, new Date(), {
    from: '2.0.1',
    to: '2.0.2',
    sessions: record('c'),
  });
  expect(s.settle(() => Promise.resolve()).stopped).toEqual(record('c'));
  expect(selfUpdateMarker.consumeStop(dataDir)).toEqual([]);
  s.close();
});
