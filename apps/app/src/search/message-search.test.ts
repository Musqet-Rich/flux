import type { Requests } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { box, session } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { Connection } from '../connection/connection.ts';
import { messageSearch } from './message-search.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const hit = { session, place: { log: `${box}.run1`, seq: 1 }, text: 'x' };

const passed = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

// A box that answers when the test says so.
const world = () => {
  const seam = new HandSeam();
  const search = messageSearch(new Connection(seam, { version: '3.0.0' }));
  const { line } = seam;
  line.hello();
  const at = (index: number): ReturnType<typeof line.last> => {
    const found = line.asked('search')[index];
    if (found === undefined) throw new Error('nobody asked');
    return found;
  };
  return {
    search,
    texts: () => line.asked('search').map(({ params }) => params),
    answer: async (index: number, answer: Requests['search']['result']) => {
      line.answer(at(index), answer);
      await passed();
    },
    refuse: async (index: number, code: string) => {
      line.refuse(at(index), code);
      await passed();
    },
  };
};

test('the box is asked once the typing stops, for the words and nothing else', async () => {
  const { search, texts, answer } = world();
  search.look('re');
  search.look('Relay "');
  expect(search.now().state).toBe('asking');
  await vi.advanceTimersByTimeAsync(1000);
  expect(texts()).toEqual([{ text: 'relay' }]);
  // The same words again are no other question.
  search.look('relay ');
  await answer(0, { hits: [hit] });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(texts()).toHaveLength(1);
  expect(search.now()).toMatchObject({ state: 'here', hits: [hit] });
});

test('only the answer to the last question counts', async () => {
  const { search, answer, refuse } = world();
  search.look('one');
  await vi.advanceTimersByTimeAsync(1000);
  search.look('two');
  await vi.advanceTimersByTimeAsync(1000);
  await answer(1, { hits: [hit] });
  await refuse(0, 'overtaken');
  expect(search.now()).toMatchObject({ state: 'here', hits: [hit] });
  search.look(' ');
  expect(search.now()).toEqual({ state: 'none', hits: [] });
});

test('while the box still reads it is asked again, until the search is closed', async () => {
  const { search, texts, answer } = world();
  search.look('relay');
  await vi.advanceTimersByTimeAsync(1000);
  await answer(0, { hits: [], unfinished: true });
  await vi.advanceTimersByTimeAsync(10_000);
  expect(texts()).toHaveLength(2);
  await answer(1, { hits: [hit], unfinished: true });
  expect(search.now().hits).toEqual([hit]);
  search.close();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(texts()).toHaveLength(2);
});

test('a refusal says why', async () => {
  const { search, refuse } = world();
  search.look('relay');
  await vi.advanceTimersByTimeAsync(1000);
  await refuse(0, 'unsupported');
  expect(search.now()).toEqual({ state: 'failed', code: 'unsupported', hits: [] });
});
