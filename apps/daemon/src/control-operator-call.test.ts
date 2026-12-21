import { expect, test } from 'vitest';

import { createAskRegistry } from './create-ask-registry.ts';
import { createControlHandler } from './create-control-handler.ts';
import { createEventLog } from './create-event-log.ts';
import { createSessionStore } from './create-session-store.ts';
import { openDatabase } from './open-database.ts';

// flux_choices and flux_push on the box (ADR 0063 § 3): the control socket's `choices` and `push`
// through the real handler, event log and SQLite. A top-level session logs each; one with a
// manager is refused before anything is logged; a nudge sequence refuses both as it does a
// notify (ADR 0042 § 20). When the push rings is operator-push-delivery.test.ts's.

type Supervisor = ReturnType<Parameters<typeof createControlHandler>[0]['supervisor']>;

const supervisorWith = (refusal: string | null): Supervisor => ({
  send: () => Promise.reject(new Error('unused')),
  waiting: () => {},
  interrupt: () => {},
  close: () => Promise.resolve(),
  kill: () => {},
  state: () => 'running',
  holds: () => false,
  holdsOperator: () => false,
  refusal: () => refusal,
  toolCalled: () => ({ sinceWarning: null, overDeny: false }),
  resume: () => Promise.resolve(),
  provenance: () => [],
  interrupted: () => false,
  unconsumed: () => false,
  inFlight: () => ({ turn: [], queued: [] }),
  managerCompact: () => Promise.resolve(0),
});

// The handler's options this file never reaches.
const unused = {
  pairingUrl: () => 'u',
  revokeDevice: () => Promise.resolve(),
  openSession: () => Promise.reject(new Error('unused')),
  archiveSession: () => Promise.resolve(),
  clearSession: () => Promise.reject(new Error('unused')),
  renameSession: () => {
    throw new Error('unused');
  },
  getAgents: () => [],
};

// `slots` are what the session's plain push slot answers, in order: true rings, false does not.
const setup = (
  refusal: string | null = null,
  slots: boolean[] = [],
  failAppend = false,
  held = false,
) => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const base = {
    repo: '/r',
    worktree: '/w',
    branch: 'b',
    base: 'HEAD',
    harness: 'claude' as const,
  };
  sessions.create({ ...base, session: 'd', title: 'Director', manager: true, chain: true });
  sessions.create({ ...base, session: 'b1', title: 'Builder', parent: 'd' });
  const given = { back: 0 };
  const append: typeof log.append = (session, input) => {
    if (failAppend) throw new Error('disk full');
    return log.append(session, input);
  };
  const emitted: string[] = [];
  const handle = createControlHandler({
    log: { ...log, append },
    sessions,
    asks: createAskRegistry(),
    supervisor: () => supervisorWith(refusal),
    emit: (event) => {
      emitted.push(event.type);
    },
    pushSlot: () =>
      slots.shift() === false
        ? null
        : () => {
            given.back += 1;
          },
    pushHeld: () => held,
    ...unused,
  });
  const logged = (session: string, type: string) =>
    log
      .read(session, 0, 50)
      .events.filter((e) => e.type === type)
      .map((e) => e.payload);
  return { handle, emitted, logged, given };
};

test('flux_choices logs one event per call, each with its options, and it is broadcast', async () => {
  const { handle, emitted, logged } = setup();
  await expect(handle({ type: 'choices', session: 'd', options: ['Yes', 'No'] })).resolves.toEqual(
    {},
  );
  await handle({ type: 'choices', session: 'd', options: ['Ship it'] });
  expect(logged('d', 'choices')).toEqual([{ options: ['Yes', 'No'] }, { options: ['Ship it'] }]);
  expect(emitted).toEqual(['choices', 'choices']);
});

test('a flux_push with a slot is logged to ring; one without is logged notPushed', async () => {
  const { handle, emitted, logged } = setup(null, [true, false]);
  await expect(handle({ type: 'push', session: 'd', text: 'prod is down' })).resolves.toEqual({
    pushed: true,
    held: false,
  });
  await expect(handle({ type: 'push', session: 'd', text: 'still down' })).resolves.toEqual({
    pushed: false,
    held: false,
  });
  expect(logged('d', 'push')).toEqual([
    { text: 'prod is down' },
    { text: 'still down', notPushed: true },
  ]);
  expect(emitted).toEqual(['push', 'push']);
});

test('a flux_push in quiet hours is logged held, and the agent is told', async () => {
  const { handle, logged } = setup(null, [true, false], false, true);
  await expect(handle({ type: 'push', session: 'd', text: 'night' })).resolves.toEqual({
    pushed: true,
    held: true,
  });
  // One past the limit is not held: it never rings.
  await expect(handle({ type: 'push', session: 'd', text: 'again' })).resolves.toEqual({
    pushed: false,
    held: false,
  });
  expect(logged('d', 'push')).toEqual([
    { text: 'night', held: true },
    { text: 'again', notPushed: true },
  ]);
});

test('a push that fails to log gives its slot back, since nothing rang', async () => {
  const { handle, emitted, given } = setup(null, [true], true);
  await expect(handle({ type: 'push', session: 'd', text: 'x' })).rejects.toThrow('disk full');
  expect([given.back, emitted]).toEqual([1, []]);
});

test.each([
  ['choices', { type: 'choices', session: 'b1', options: ['Yes'] }],
  ['push', { type: 'push', session: 'b1', text: 'help' }],
] satisfies [string, Parameters<ReturnType<typeof setup>['handle']>[0]][])(
  'a session with a manager is refused %s, and nothing is logged',
  async (type, r) => {
    const { handle, emitted, logged } = setup();
    await expect(handle(r)).rejects.toThrow(
      `flux_${type} is only for a top-level session. This session has a manager: report to it with flux_report instead.`,
    );
    expect([logged('b1', type), emitted]).toEqual([[], []]);
  },
);

test('a nudge sequence refuses both as it does a notify', async () => {
  const { handle, logged } = setup('not now');
  await expect(handle({ type: 'push', session: 'd', text: 'x' })).rejects.toThrow('not now');
  await expect(handle({ type: 'choices', session: 'd', options: ['a'] })).rejects.toThrow(
    'not now',
  );
  expect([logged('d', 'push'), logged('d', 'choices')]).toEqual([[], []]);
});
