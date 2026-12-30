import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { besideLog } from '../test/beside-log.ts';
import { hereWith } from '../test/here-with.ts';
import { never, say } from '../test/running-agent.ts';
import { type SessionsWorld, sessionsWorld } from '../test/sessions-world.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { scriptedAgent } from './agent/scripted-agent.ts';
import { awakeClock } from './away/awake-clock.ts';
import { lastAwake } from './away/last-awake.ts';

// That a box notes when it was last awake, and notices that it slept. The clock is the test's own.

const second = 1000;
const minute = 60 * second;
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

interface AwakeWorld extends Pick<SessionsWorld, 'store' | 'order' | 'opened' | 'warnings'> {
  folder: string;
  run: () => () => Promise<void>;
  // One beat, this long after the last. The processors count only while the computer is awake.
  beat: (passed?: number) => Promise<void>;
}

const world = async (): Promise<AwakeWorld> => {
  const { store, order, opened, warnings, run } = await sessionsWorld();
  const folder = await tempFolder();
  const agent = scriptedAgent(() => [say('I begin.'), { do: 'wait', until: never }]);
  const beside = besideLog(folder, now);
  return {
    store,
    order,
    opened,
    warnings,
    folder,
    run: () => {
      const awake = awakeClock(folder, now, () => {});
      return run({ ...hereWith(agent), ...beside, awake, now });
    },
    beat: async (passed = 5 * second) => {
      time += passed;
      await vi.advanceTimersByTimeAsync(5 * second);
      await opened();
    },
  };
};

const beats = async (beat: AwakeWorld['beat'], count: number): Promise<void> => {
  if (count === 0) return;
  await beat();
  await beats(beat, count - 1);
};

test('it notes the time every minute until it is closed', async () => {
  const { folder, run, beat, opened } = await world();
  const close = run();
  await opened();
  const { read } = lastAwake(folder);
  expect(read()).toBe(start);
  await beats(beat, 11);
  expect(read()).toBe(start);
  await beat();
  expect(read()).toBe(start + 60 * second);
  await close();
  expect(vi.getTimerCount()).toBe(0);
});

test('a start that asks nothing leaves an old note for ten minutes', async () => {
  const { folder, run, beat, opened } = await world();
  const { read, write } = lastAwake(folder);
  write(start - 3 * 60 * minute);
  run();
  await opened();
  expect(read()).toBe(start - 3 * 60 * minute);
  await beats(beat, 119);
  expect(read()).toBe(start - 3 * 60 * minute);
  await beat();
  expect(read()).toBe(start + 10 * minute);
});

test('a new box that is started again within a second goes on, and does not ask', async () => {
  const { store, run, order, opened } = await world();
  const close = run();
  const [, body] = order({ until: start + day });
  store.append([body]);
  await opened();
  await vi.waitFor(() => {
    expect(store.values('session.state')[0]?.body.doing).toBe('turn');
  });
  await close();
  time += second;
  const before = store.values('session.state')[0]?.seq;
  run();
  await opened();
  await vi.waitFor(() => {
    expect(store.values('session.state')[0]?.seq).not.toBe(before);
  });
  await vi.waitFor(() => {
    expect(store.values('session.state')[0]?.body).toMatchObject({ doing: 'turn', why: null });
  });
});

test('a sleep of more than a day is noticed by the first beat, which asks', async () => {
  const { store, folder, run, order, beat, opened, warnings } = await world();
  run();
  const [, body] = order({ until: start + day });
  store.append([body]);
  await opened();
  await vi.waitFor(() => {
    expect(store.values('session.state')[0]?.body.doing).toBe('turn');
  });
  await beat();
  await beat(2 * day);
  await vi.waitFor(() => {
    expect(store.values('session.state')[0]?.body).toMatchObject({
      run: 'needs_you',
      why: 'away',
      awaySince: start,
    });
  });
  await beat();
  expect(lastAwake(folder).read()).toBe(start + 2 * day + 10 * second);
  expect(warnings).toEqual([]);
});

// The computer sleeps for three hours, and is awake for two minutes of them.
const naps = async (beat: AwakeWorld['beat'], count: number): Promise<void> => {
  if (count === 0) return;
  await beat(178 * minute);
  await beats(beat, 24);
  await naps(beat, count - 1);
};

test('a laptop that wakes for a moment now and then asks once after a day, and goes on', async () => {
  const { store, folder, run, order, beat, opened } = await world();
  run();
  const [, body] = order({ until: start + 9 * day });
  store.append([body]);
  await opened();
  await vi.waitFor(() => {
    expect(store.values('session.state')[0]?.body.doing).toBe('turn');
  });
  await beat();
  const { read } = lastAwake(folder);
  await naps(beat, 8);
  expect(read()).toBe(start);
  expect(store.values('session.state')[0]?.body).toMatchObject({ run: 'working', why: null });
  await beat(178 * minute);
  await vi.waitFor(() => {
    expect(store.values('session.state')[0]?.body).toMatchObject({
      run: 'needs_you',
      why: 'away',
      awaySince: start,
    });
  });
  await beat();
  const asked = time;
  expect(read()).toBe(asked);
  await naps(beat, 2);
  expect(read()).toBe(asked);
  expect(store.values('session.state')[0]?.body.awaySince).toBe(start);
});

test('whatever wakes it first, nothing starts before it is known that it slept', async () => {
  const { store, run, order, opened } = await world();
  run();
  const [, body] = order({ until: start + 9 * day });
  store.append([body]);
  await opened();
  await vi.waitFor(() => {
    expect(store.values('session.state')[0]?.body.doing).toBe('turn');
  });
  time += 2 * day;
  // Something else than the beat, such as an entry of another box.
  store.append([{ kind: 'setting', body: { name: 'send', value: 'queue' } }]);
  await opened();
  await vi.waitFor(() => {
    expect(store.values('session.state')[0]?.body.why).toBe('away');
  });
});
