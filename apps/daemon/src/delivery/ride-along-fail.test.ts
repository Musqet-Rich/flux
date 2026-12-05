import { expect, test } from 'vitest';

import { sessionHarness } from '../../test/session-harness.ts';
import { claudeAdapter } from '../claude/claude-adapter.ts';
import { createGitService } from '../create-git-service.ts';
import { createSessionSupervisor } from '../create-session-supervisor.ts';
import { DaemonError } from '../daemon-error.ts';
import { createInboxStore } from '../routing/create-inbox-store.ts';
import { createDelivery } from './create-delivery.ts';

// ADR 0042 § 7: entries that rode along with an operator write whose agent could not be spawned
// (a spawn that throws as it is called) go back to `queued` with a failure, and nothing is left
// waiting for a turn, so the next wake still goes out; a ride that throws as it is made (its
// `wake` row's emit, here) does the same, and the operator's write goes alone.

const flush = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

const setup = async (emitThrows: boolean) => {
  const h = await sessionHarness();
  h.db.prepare('UPDATE sessions SET manager = 1, chain = 1').run();
  h.sessions.create({ ...h.sessions.get('s1'), session: 'c', parent: 's1', manager: false });
  const supervisor = createSessionSupervisor({
    record: h.sessions.get('s1'),
    log: h.log,
    sessions: h.sessions,
    git: createGitService(),
    adapter: claudeAdapter(h.worktree, { configDir: h.configDir }),
    spawn: () => {
      throw new DaemonError('agent_unavailable', 'no agent');
    },
    emit: () => {},
    emitEphemeral: () => {},
  });
  const inbox = createInboxStore(h.db, () => new Date());
  const clock = { t: 0 };
  const timers: (() => void)[] = [];
  const schedule = (run: () => void) => {
    timers.push(run);
    return { cancel: () => {} };
  };
  const settings = { getRouting: () => true };
  const delivery = createDelivery({ ...h, inbox, settings, now: () => clock.t, schedule });
  const throws = { left: emitThrows ? 1 : 0 };
  const emit = (): void => {
    throws.left -= 1;
    if (throws.left === 0) throw new DaemonError('internal', 'emit failed');
  };
  delivery.connect({ emit, supervisor: () => supervisor, chainGate: true });
  const entry = { id: 'e1', manager: 's1', child: 'c', kind: 'done', waking: true, text: 'ok' };
  inbox.add(entry, () => {});
  const ride = () => delivery.rideAlong('s1');
  const sent = supervisor.send('hi', [], [], null, [], 'operator', undefined, ride);
  const fire = (): void => {
    clock.t += 5000;
    for (const run of timers.splice(0)) run();
  };
  const wakes = (): number => h.log.read('s1', 0).events.filter((e) => e.type === 'wake').length;
  const close = async (): Promise<void> => {
    delivery.stop();
    await h.supervisor.close();
  };
  return { supervisor, inbox, sent, fire, wakes, close };
};

test('a ride whose spawn throws settles as failed, and the next wake still goes', async () => {
  const t = await setup(false);
  await expect(t.sent).rejects.toMatchObject({ code: 'agent_unavailable' });
  expect(t.inbox.entries('s1', ['queued'])).toMatchObject([{ failures: 1 }]);
  expect(t.supervisor.unconsumed()).toBe(false);
  t.fire();
  await flush();
  expect(t.wakes()).toBe(2);
  await t.close();
});

test('a ride that throws as it is made sends its entries back and the write goes alone', async () => {
  const t = await setup(true);
  await expect(t.sent).rejects.toMatchObject({ code: 'agent_unavailable' });
  expect(t.inbox.entries('s1', ['queued'])).toMatchObject([{ failures: 1 }]);
  t.fire();
  await flush();
  expect(t.wakes()).toBe(2);
  await t.close();
});
