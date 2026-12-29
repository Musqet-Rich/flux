import { join } from 'node:path';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import type { AnswersWorld } from '../../test/answers-world.ts';
import { answersWorld } from '../../test/answers-world.ts';
import { rounds } from '../../test/rounds.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import type { LogStore } from '../log/log-store.ts';
import { cleanDetails } from './clean-details.ts';
import { Details } from './details.ts';

const hour = 60 * 60 * 1000;
const day = 24 * hour;

let world: AnswersWorld;
let details: Details;
let time: number;
let said: string[];
const warn = (sentence: string): void => {
  said.push(sentence);
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  world = await answersWorld();
  time = 1_000_000;
  said = [];
  details = new Details(join(await tempFolder(), 'details.db'), warn);
  const { session, append } = world;
  const body = { run: 'finished', doing: 'none', turn: { id: 't', openedBy: 'message' } };
  append({ kind: 'session.state', session, term: 1, body });
  const value = { place: 'settled', at: time, turn: 't' };
  append({ kind: 'session.mark', session, body: { name: 'place', value } });
  const tool = { turn: 't', name: 'Bash', title: '', input: 'x' };
  for (const at of Array.from({ length: 250 }).keys())
    details.started({ ...tool, session, id: `a${String(at)}` });
  details.started({ ...tool, session: 'another', id: 'b' });
});
afterEach(() => {
  vi.useRealTimers();
});

const clean = (store: LogStore = world.store): (() => Promise<void>) => {
  const close = cleanDetails({ details, store, now: () => time, warn });
  onTestFinished(async () => {
    await close();
    details.close();
  });
  return close;
};
// More than the steps that all of them take.
const after = async (count = 200): Promise<string[]> => {
  await rounds(count);
  return details.sessions();
};

test('what is due goes at the start, and nothing else', async () => {
  time += 90 * day;
  clean();
  expect(await after()).toEqual(['another']);
  expect(said).toEqual([]);
});

test('what comes to be due goes some hours later', async () => {
  clean();
  expect(await after()).toHaveLength(2);
  time += 90 * day;
  await vi.advanceTimersByTimeAsync(6 * hour - 1);
  expect(await after()).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(await after()).toEqual(['another']);
});

test('once closed it looks no more', async () => {
  const close = clean();
  await after();
  await close();
  time += 90 * day;
  expect(vi.getTimerCount()).toBe(0);
  await vi.advanceTimersByTimeAsync(6 * hour);
  expect(await after()).toHaveLength(2);
});

test('closing it does not wait for all that is due', async () => {
  time += 90 * day;
  const forgetSome = vi.spyOn(details, 'forgetSome');
  const close = clean();
  await after(3);
  await close();
  const { length } = forgetSome.mock.calls;
  expect(details.sessions()).toHaveLength(2);
  await after();
  expect(forgetSome).toHaveBeenCalledTimes(length);
});

test('it has ended only once the step that was due is over', async () => {
  const close = clean();
  const ended = vi.fn<() => void>();
  const closing = close().then(ended);
  await new Promise<void>((resolve) => {
    process.nextTick(resolve);
  });
  expect(ended).not.toHaveBeenCalled();
  await closing;
  expect(ended).toHaveBeenCalledTimes(1);
});

test('then the file is made smaller, for as long as there is something to give back', async () => {
  const shrinkSome = vi.spyOn(details, 'shrinkSome').mockReturnValueOnce(true);
  shrinkSome.mockReturnValueOnce(true).mockReturnValue(false);
  clean();
  await after();
  expect(shrinkSome).toHaveBeenCalledTimes(3);
});

test('trouble with the log is said, and it is tried again', async () => {
  time += 90 * day;
  const toErase = vi.fn<LogStore['toErase']>(world.store.toErase).mockImplementationOnce(() => {
    throw new Error('words of the log');
  });
  clean({ ...world.store, toErase });
  expect(await after()).toHaveLength(2);
  expect(said).toEqual([expect.stringContaining('were not deleted')]);
  await vi.advanceTimersByTimeAsync(6 * hour);
  expect(await after()).toEqual(['another']);
});
