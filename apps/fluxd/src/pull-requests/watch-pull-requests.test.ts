import type { PullRequest } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { type AnswersWorld, answersWorld } from '../../test/answers-world.ts';
import { type HandGithub, handGithub, seenAs } from '../../test/hand-github.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import type { LogStore } from '../log/log-store.ts';
import { watchPullRequests } from './watch-pull-requests.ts';

const one = 'github.com/team/web#1';
const two = 'github.com/team/web#2';
const minute = 60_000;

let world: AnswersWorld;
let hub: HandGithub;
let time: number;
let fault: (error: unknown) => void;
let end: () => Promise<void>;

const open = (id: string, more: Partial<PullRequest> = {}): PullRequest => ({
  id,
  state: 'open',
  waits: false,
  ...more,
});
const has = (pullRequests: readonly PullRequest[], session = world.session): void => {
  const body = { run: 'finished', doing: 'none', pullRequests };
  world.append({ kind: 'session.state', session, term: 1, body });
};
const another = (name: string): string => {
  const session = `${world.box.id}-${name}`;
  const body = { agent: 'claude', title: 'x', message: { text: 'x' } };
  world.append({ kind: 'session.created', session, body });
  return session;
};
const now = (session = world.session): PullRequest[] =>
  world.store.values('session.state', session)[0]?.body.pullRequests ?? [];
const written = (): number => world.store.values('session.state', world.session)[0]?.seq ?? 0;
const start = async (log = world.store): Promise<void> => {
  end = watchPullRequests({
    github: hub,
    log,
    box: world.box.id,
    live: () => {},
    now: () => time,
    fault,
  });
  await vi.advanceTimersByTimeAsync(0);
};
const pass = async (minutes: number): Promise<void> => {
  if (minutes === 0) return;
  time += minute;
  await vi.advanceTimersByTimeAsync(minute);
  await pass(minutes - 1);
};

beforeEach(async () => {
  world = await answersWorld();
  hub = handGithub();
  time = 1_000_000;
  // Nobody catches it, so the run fails.
  fault = (error) => {
    throw error;
  };
  vi.useFakeTimers();
});
afterEach(async () => {
  await end();
  vi.useRealTimers();
});

test('while no pull request is open nobody is asked', async () => {
  has([open(one, { state: 'merged' }), open(two, { state: 'closed' })]);
  await start();
  await pass(10);
  expect(hub.asked).toEqual([]);
});

test('an open one is looked at at once and every minute, and what is new is written', async () => {
  has([open(one, { waits: true }), open(two, { state: 'merged' })]);
  hub.answers = { seen: new Map([[one, seenAs({ checks: 'running' })]]) };
  await start();
  const seen = { ...seenAs({ checks: 'running' }), id: one, waits: true, trouble: null };
  expect(now()).toEqual([seen, open(two, { state: 'merged' })]);
  hub.answers = { seen: new Map([[one, seenAs({ checks: 'passed' })]]) };
  await pass(1);
  expect(now()[0]?.checks).toBe('passed');
  expect(hub.asked).toEqual([[one], [one]]);
});

test('what is not new is not written', async () => {
  has([open(one)]);
  hub.answers = { seen: new Map([[one, seenAs()]]) };
  await start();
  const before = written();
  await pass(5);
  expect(hub.asked).toHaveLength(6);
  expect(written()).toBe(before);
});

test('one that was merged is not asked about again', async () => {
  has([open(one)]);
  hub.answers = { seen: new Map([[one, seenAs({ state: 'merged' })]]) };
  await start();
  await pass(5);
  expect(now()[0]?.state).toBe('merged');
  expect(hub.asked).toHaveLength(1);
});

test('two sessions that have the same one ask once, and both hear of it', async () => {
  const other = another('two');
  has([open(one)]);
  has([open(one.toUpperCase().replace('GITHUB.COM', 'github.com'))], other);
  hub.answers = { seen: new Map([[one, seenAs()]]) };
  await start();
  expect(hub.asked).toEqual([[one]]);
  expect(now()[0]?.title).toBe('Fix the clock');
  expect(now(other)[0]?.title).toBe('Fix the clock');
});

test('those of a deleted session and of one settled by hand are left alone', async () => {
  const other = another('two');
  has([open(one)]);
  has([open(two)], other);
  world.append(
    { kind: 'session.deleted', session: other, body: { deleted: true } },
    {
      kind: 'session.mark',
      session: world.session,
      body: { name: 'place', value: { place: 'settled', at: 1, turn: null } },
    },
  );
  await start();
  expect(hub.asked).toEqual([]);
  // It is taken out again.
  const body = { name: 'place', value: null };
  world.append({ kind: 'session.mark', session: world.session, body });
  await pass(1);
  expect(hub.asked).toEqual([[one]]);
});

test('more than 25 are asked about one part after the other', async () => {
  const all = Array.from({ length: 60 }, (_, at) => `github.com/team/web#${String(at + 1)}`);
  has(all.slice(0, 40).map((id) => open(id)));
  has(
    all.slice(40).map((id) => open(id)),
    another('two'),
  );
  await start();
  expect(hub.asked.map((ids) => ids.length)).toEqual([25, 25, 10]);
  expect(hub.asked.flat().toSorted()).toEqual(all.toSorted());
});

test('with little left of the budget it waits for the next one', async () => {
  has([open(one)]);
  const until = time + 20 * minute;
  hub.answers = { left: { questions: 199, until } };
  await start();
  await pass(20);
  expect(hub.asked).toHaveLength(1);
  hub.answers = { left: { questions: 200, until } };
  await pass(2);
  expect(hub.asked).toHaveLength(3);
});

// The minutes at which it was asked in this time, from the first on.
const askedAt = async (minutes: number): Promise<number[]> => {
  const at: number[] = [];
  const begin = time;
  const { ask } = hub;
  vi.spyOn(hub, 'ask').mockImplementation((ids) => {
    at.push((time - begin) / minute);
    return ask(ids);
  });
  await start();
  await pass(minutes);
  return at;
};

test('without an answer it waits longer each time, and tells after half an hour', async () => {
  has([open(one, { title: 'As before' })]);
  hub.answers = 'no_answer';
  expect(await askedAt(20)).toEqual([0, 2, 6, 14]);
  expect(now()).toEqual([open(one, { title: 'As before' })]);
  await pass(10);
  expect(now()).toEqual([open(one, { title: 'As before', trouble: 'no_answer' })]);
  hub.answers = { seen: new Map([[one, seenAs()]]) };
  await pass(30);
  expect(now()[0]).toMatchObject({ title: 'Fix the clock', trouble: null });
});

test('at a limit it waits a quarter of an hour at least, and half an hour at most', async () => {
  has([open(one)]);
  hub.answers = 'limited';
  expect(await askedAt(110)).toEqual([0, 15, 30, 45, 61, 91]);
});

test.each(['no_program', 'signed_out'] as const)(
  '%s is told at once, and looked at again every 5 minutes at most',
  async (why) => {
    has([open(one)]);
    hub.answers = why;
    expect(await askedAt(17)).toEqual([0, 2, 6, 11, 16]);
    expect(now()[0]?.trouble).toBe(why);
  },
);

test('one that is refused is told, and asked for every half hour while the others go on', async () => {
  has([open(one), open(two)]);
  hub.answers = { refused: new Set([one]), seen: new Map([[two, seenAs()]]) };
  await start();
  expect(now()[0]).toEqual(open(one, { trouble: 'refused' }));
  await pass(29);
  expect(hub.asked.filter((ids) => ids.includes(one))).toHaveLength(1);
  expect(hub.asked).toHaveLength(30);
  hub.answers = { seen: new Map([one, two].map((id) => [id, seenAs()])) };
  await pass(1);
  expect(now()[0]).toMatchObject({ title: 'Fix the clock', trouble: null });
});

test('what the session went through meanwhile stays', async () => {
  has([open(one)]);
  const answer = Promise.withResolvers<never>();
  vi.spyOn(hub, 'ask').mockReturnValueOnce(answer.promise);
  await start();
  has([open(one, { waits: true }), open(two)]);
  await pass(3);
  expect(hub.asked).toEqual([]);
  answer.resolve({ seen: new Map([[one, seenAs()]]), refused: new Set() } as never);
  await vi.advanceTimersByTimeAsync(0);
  expect(now()).toMatchObject([{ id: one, waits: true, title: 'Fix the clock' }, open(two)]);
});

test('closing it waits for the last question, writes nothing more and asks no more', async () => {
  has([open(one)]);
  const answer = Promise.withResolvers<never>();
  vi.spyOn(hub, 'ask').mockReturnValueOnce(answer.promise);
  await start();
  const closed = end();
  expect(hub.isClosed).toBe(true);
  answer.resolve({ seen: new Map([[one, seenAs()]]), refused: new Set() } as never);
  await closed;
  await pass(5);
  expect(now()).toEqual([open(one)]);
  expect(hub.asked).toEqual([]);
});

test('what goes wrong in fluxd itself is told as such, and it goes on', async () => {
  const faults: unknown[] = [];
  fault = (error) => {
    faults.push(error);
  };
  has([open(one)]);
  const wrong = new Error('wrong');
  vi.spyOn(hub, 'ask').mockRejectedValueOnce(wrong);
  await start();
  expect(faults).toEqual([wrong]);
  await pass(1);
  expect(hub.asked).toEqual([[one]]);
});

test('a log that cannot be read ends nothing: it is told, and looked at again', async () => {
  const faults: unknown[] = [];
  fault = (error) => {
    faults.push(error);
  };
  has([open(one)]);
  const wrong = new Error('wrong');
  const values = vi.fn<LogStore['values']>(world.store.values).mockImplementationOnce(() => {
    throw wrong;
  });
  await start({ ...world.store, values: values as LogStore['values'] });
  expect([faults, hub.asked]).toEqual([[wrong], []]);
  await pass(1);
  expect(hub.asked).toEqual([[one]]);
});

test('one session that cannot be written keeps no other from it, and is written later', async () => {
  const faults: unknown[] = [];
  fault = (error) => {
    faults.push(error);
  };
  const other = another('two');
  has([open(one)]);
  has([open(one)], other);
  hub.answers = { seen: new Map([[one, seenAs()]]) };
  const wrong = new Error('wrong');
  const append = vi.fn<LogStore['append']>(world.store.append).mockImplementationOnce(() => {
    throw wrong;
  });
  await start({ ...world.store, append });
  // A full disk is told by the sessions, and is no fault.
  expect(faults).toEqual([wrong]);
  const told = (): number =>
    [now(), now(other)].filter(([first]) => first?.title === 'Fix the clock').length;
  expect(told()).toBe(1);
  append.mockImplementationOnce(() => {
    throw new DiskFullError(new Error('made up'));
  });
  await pass(1);
  expect(told()).toBe(1);
  await pass(1);
  expect(told()).toBe(2);
  expect(faults).toEqual([wrong]);
});
