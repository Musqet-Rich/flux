import { expect, test, vi } from 'vitest';

import type { SessionHarness } from '../../test/session-harness.ts';
import { nudgeSettings } from '../../test/nudge-harness.ts';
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
// `wake` row's emit, here) does the same, and the operator's write goes alone; and a paced wake
// that throws as it is made is logged, never thrown into its timer, and retried only after the
// spacing.

const flush = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

// The real supervisor over the harness's stores, with a spawn that throws as it is called.
const unspawnable = (h: SessionHarness) =>
  createSessionSupervisor({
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

// Where a wake throws once as it is made: its `wake` row's emit, or its text (the manager's
// context size, read inside the inbox move).
type Fault = 'emit' | 'text' | null;

const faulty = (h: SessionHarness, fault: Fault) => {
  const left = { emit: fault === 'emit' ? 1 : 0, text: fault === 'text' ? 1 : 0 };
  const once = (which: 'emit' | 'text'): void => {
    left[which] -= 1;
    if (left[which] === 0) throw new DaemonError('internal', `${which} failed`);
  };
  const emit = (): void => {
    once('emit');
  };
  const context = (session: string) => {
    once('text');
    return h.sessions.context(session);
  };
  return { emit, sessions: { ...h.sessions, context } };
};

const failQueued = (): void => {
  throw new DaemonError('internal', 'count failed');
};

// An inbox whose `failQueued` throws too, when `uncounted`.
const inboxOf = (h: SessionHarness, uncounted: boolean) => {
  const inbox = createInboxStore(h.db, () => new Date());
  return uncounted ? { ...inbox, failQueued } : inbox;
};

const setup = async (fault: Fault, uncounted = false) => {
  const h = await sessionHarness();
  h.db.prepare('UPDATE sessions SET manager = 1, chain = 1').run();
  h.sessions.create({ ...h.sessions.get('s1'), session: 'c', parent: 's1', manager: false });
  const supervisor = unspawnable(h);
  const inbox = inboxOf(h, uncounted);
  const clock = { t: 0 };
  const timers: (() => void)[] = [];
  const schedule = (run: () => void) => {
    timers.push(run);
    return { cancel: () => {} };
  };
  const settings = { get: () => nudgeSettings, getRouting: () => true };
  const { emit, sessions } = faulty(h, fault);
  const delivery = createDelivery({
    ...h,
    sessions,
    inbox,
    settings,
    now: () => clock.t,
    schedule,
  });
  delivery.connect({ emit, supervisor: () => supervisor, chainGate: true });
  const entry = { id: 'e1', manager: 's1', child: 'c', kind: 'done', waking: true, text: 'ok' };
  inbox.add(entry, () => {});
  const ride = () => delivery.rideAlong('s1');
  const send = () => supervisor.send('hi', [], [], null, [], 'operator', undefined, ride);
  const routed = () => {
    const payload = { target: 's1', entryId: 'e1', kind: 'done', waking: true };
    delivery.observe(h.log.append('c', { type: 'routed', payload }));
  };
  // Moves the clock 5 seconds `times` times, firing what is due each time.
  const fire = (times = 1): void => {
    for (let i = 0; i < times; i += 1) {
      clock.t += 5000;
      for (const run of timers.splice(0)) run();
    }
  };
  const wakes = (): number => h.log.read('s1', 0).events.filter((e) => e.type === 'wake').length;
  const close = async (): Promise<void> => {
    delivery.stop();
    await h.supervisor.close();
  };
  return { supervisor, inbox, send, routed, fire, wakes, close };
};

test('a ride whose spawn throws settles as failed, and the next wake still goes', async () => {
  const t = await setup(null);
  await expect(t.send()).rejects.toMatchObject({ code: 'agent_unavailable' });
  expect(t.inbox.entries('s1', ['queued'])).toMatchObject([{ failures: 1 }]);
  expect(t.supervisor.unconsumed()).toBe(false);
  t.fire();
  await flush();
  expect(t.wakes()).toBe(2);
  await t.close();
});

test('a ride that throws as it is made sends its entries back and the write goes alone', async () => {
  const t = await setup('emit');
  await expect(t.send()).rejects.toMatchObject({ code: 'agent_unavailable' });
  expect(t.inbox.entries('s1', ['queued'])).toMatchObject([{ failures: 1 }]);
  t.fire();
  await flush();
  expect(t.wakes()).toBe(2);
  await t.close();
});

// A fault in the text rolls the `wake` row back; either way a failure is counted, and the next
// wake is armed for after the spacing.
test.each<Fault>(['emit', 'text'])(
  'a paced wake whose %s throws is retried after it',
  async (f) => {
    const t = await setup(f);
    t.routed();
    t.fire();
    expect(t.inbox.entries('s1', ['queued'])).toMatchObject([{ failures: 1 }]);
    const made = t.wakes();
    t.fire(23);
    expect(t.wakes()).toBe(made);
    t.fire();
    await flush();
    expect(t.wakes()).toBe(made + 1);
    await t.close();
  },
);

// G34: a failure count that throws is logged on its own, and the claim's error is the one logged.
test('a paced wake whose failure count throws too logs the claim error, not that one', async () => {
  const t = await setup('text', true);
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  t.routed();
  t.fire();
  const lines = logged.mock.calls.map((c) => String(c[0]));
  logged.mockRestore();
  expect(lines).toEqual([
    expect.stringContaining('failure not counted: DaemonError: count failed'),
    expect.stringContaining('no wake made: DaemonError: text failed'),
  ]);
  expect(t.wakes()).toBe(0);
  await t.close();
});
