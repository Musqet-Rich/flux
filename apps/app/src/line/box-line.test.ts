import { afterEach, expect, test, vi } from 'vitest';

import { relayUrl, world } from '../../test/line-world.ts';
import type { World } from '../../test/line-world.ts';
import type { BoxLineOptions } from './box-line.ts';
import { BoxLine } from './box-line.ts';

// What whoever opens one connection is promised.

afterEach(() => {
  vi.unstubAllGlobals();
});

const dial = ({ app, box }: World): { said: string[]; line: BoxLine } => {
  const said: string[] = [];
  const options: BoxLineOptions = {
    relay: relayUrl,
    own: app.pair,
    box: { id: box.id, key: box.pair.publicKey },
    records: () => [],
    brought: (records) => {
      said.push(`brought ${records.length}`);
      return Promise.resolve();
    },
    up: () => {
      said.push('up');
    },
    frame: ({ type }) => {
      said.push(type);
    },
    over: ({ why }) => {
      said.push(why);
    },
  };
  return { said, line: new BoxLine(options) };
};

test('is up once, whatever records come later', async () => {
  const made = await world();
  const { said } = dial(made);
  const [end] = await made.box.calls.count(1);
  await end?.got.count(2);
  await end?.say({ type: 'members', records: [] });
  await end?.say({ type: 'live', topic: 'x', data: {} });
  await vi.waitFor(() => {
    expect(said).toContain('live');
  });
  expect(said).toEqual(['brought 2', 'up', 'brought 0', 'live']);
});

test('is not over before whoever opened it has it', async () => {
  const made = await world();
  vi.stubGlobal('WebSocket', () => {
    throw new Error('not allowed here');
  });
  const { said } = dial(made);
  expect(said).toEqual([]);
  await Promise.resolve();
  expect(said).toEqual(['unreachable']);
});
