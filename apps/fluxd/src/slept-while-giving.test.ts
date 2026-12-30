import { setImmediate as round } from 'node:timers/promises';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { besideLog } from '../test/beside-log.ts';
import { ended, type HandAgent, handAgent } from '../test/hand-agent.ts';
import { hereWith } from '../test/here-with.ts';
import { sessionsWorld } from '../test/sessions-world.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { awakeClock } from './away/awake-clock.ts';
import { lastAwake } from './away/last-awake.ts';

// That a message whose sending was under way when the computer went to sleep is not given before it
// is known how long that was. The timers never fire here, so nothing else tells of the sleep.

const minute = 60_000;
const day = 24 * 60 * minute;
const start = 1_800_000_000_000;
let time = start;
const now = (): number => time;

beforeEach(() => {
  time = start;
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

type Step = 'signIn' | 'start';

interface HeldAgent extends HandAgent {
  readonly hold: () => void;
  // Once it is held at that step.
  readonly reached: Promise<void>;
  readonly go: () => void;
}

// From `hold` on, this step of it waits for `go`.
const heldAgent = (held: Step): HeldAgent => {
  const go = Promise.withResolvers<void>();
  const reached = Promise.withResolvers<void>();
  let isHolding = false;
  const { agent, ...hand } = handAgent();
  const wait = async (step: Step): Promise<void> => {
    if (step !== held || !isHolding) return;
    reached.resolve();
    await go.promise;
  };
  return {
    ...hand,
    agent: {
      ...agent,
      signIn: async (place) => {
        await wait('signIn');
        return agent.signIn(place);
      },
      start: async (options) => {
        await wait('start');
        return agent.start(options);
      },
    },
    hold: () => {
      isHolding = true;
    },
    reached: reached.promise,
    go: go.resolve,
  };
};

const world = async (held: Step) => {
  const { agent, given, gave, tell, hold, reached, go } = heldAgent(held);
  const { store, order, run } = await sessionsWorld();
  const folder = await tempFolder();
  lastAwake(folder).write(start);
  const awake = awakeClock(folder, now, () => {});
  run({ ...hereWith(agent), ...besideLog(folder, now), awake, now });
  const open = async (): Promise<string> => {
    store.append([order({ until: start + 9 * day })[1]]);
    await vi.waitFor(() => {
      expect(store.values('session.state')).toHaveLength(1);
    });
    return store.values('session.state')[0]?.session ?? '';
  };
  return {
    given,
    hold,
    reached,
    open,
    finish: async () => {
      await gave(1);
      tell(ended(given.map(({ id }) => id)));
    },
    send: (session: string) => {
      const args = { message: { text: 'second' }, mode: 'queue' };
      store.append([order({ name: 'session.send', to: session, args, until: start + 9 * day })[1]]);
    },
    // It wakes after so long, and what was under way is the first to go on.
    sleep: (passed: number) => {
      time += passed;
      go();
    },
    state: () => store.values('session.state')[0]?.body,
  };
};

test('a look at who pays that was under way gives nothing after a day', async () => {
  const { given, open, finish, hold, send, reached, sleep, state } = await world('signIn');
  const session = await open();
  await finish();
  hold();
  send(session);
  await reached;
  sleep(2 * day);
  await vi.waitFor(() => {
    expect(state()?.why).toBe('away');
  });
  await round();
  expect(given).toHaveLength(1);
});

test('nor does an agent that was starting', async () => {
  const { given, open, hold, reached, sleep, state } = await world('start');
  hold();
  await open();
  await reached;
  sleep(2 * day);
  await vi.waitFor(() => {
    expect(state()?.why).toBe('away');
  });
  await round();
  expect(given).toEqual([]);
});

test.each(['signIn', 'start'] as const)('after ten minutes it is given once (%s)', async (held) => {
  const { given, open, hold, reached, sleep } = await world(held);
  hold();
  await open();
  await reached;
  sleep(11 * minute);
  await vi.waitFor(() => {
    expect(given).toHaveLength(1);
  });
  await round();
  expect(given).toHaveLength(1);
});
