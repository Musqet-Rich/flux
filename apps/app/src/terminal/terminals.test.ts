import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { box, session } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { Connection } from '../connection/connection.ts';
import { ansiOutput } from './ansi-output.ts';
import type { Terminal } from './terminals.ts';
import { terminals } from './terminals.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

interface World {
  seam: HandSeam;
  terminal: Terminal;
  // The newest command, as it is shown.
  last: () => unknown;
  // Everything that waits for an answer has gone on.
  settled: () => Promise<void>;
}

const open = (): World => {
  const seam = new HandSeam();
  const connection = new Connection(seam, { version: '3.0.0' });
  seam.line.hello();
  const terminal = terminals(connection)({ box, session });
  return {
    seam,
    terminal,
    last: () => {
      const run = terminal.now().runs.at(-1);
      return run && [run.command, run.state, ansiOutput.words(run.output)];
    },
    settled: async () => {
      await vi.advanceTimersByTimeAsync(0);
    },
  };
};

// The box takes the newest command.
const takes = async ({ seam, settled }: World): Promise<void> => {
  seam.line.answer(seam.line.last('terminal.run'), {});
  await settled();
};
const says = async ({ seam, settled }: World, said: object): Promise<void> => {
  seam.line.answer(seam.line.last('terminal.read'), said);
  await settled();
};
// The line breaks, and is there again.
const breaks = async ({ seam, settled }: World): Promise<void> => {
  seam.line.events.closed();
  vi.advanceTimersByTime(500);
  seam.line.hello();
  await settled();
};
const done = { code: 0, signal: null };

test('a command is read from where it is until it is over', async () => {
  const world = open();
  const { seam, terminal, last } = world;
  terminal.run('ls');
  const { params, to } = seam.line.last('terminal.run');
  expect(params).toMatchObject({ session, command: 'ls' });
  expect(to).toBe(session);
  expect(last()).toEqual(['ls', 'asked', '']);
  await takes(world);
  await says(world, { text: 'one ' });
  expect(last()).toEqual(['ls', 'runs', 'one ']);
  await says(world, { text: '' });
  expect(seam.line.last('terminal.read').params).toMatchObject({ from: 4 });
  await says(world, { text: 'two', end: done });
  expect(last()).toEqual(['ls', 'over', 'one two']);
  expect(seam.line.asked('terminal.read')).toHaveLength(3);
});

test('after a break it goes on where it was, and is never run again', async () => {
  const world = open();
  const { seam, terminal, last } = world;
  terminal.run('ls');
  await takes(world);
  await says(world, { text: 'one ' });
  await breaks(world);
  expect(seam.line.asked('terminal.run')).toEqual([]);
  expect(seam.line.last('terminal.read').params).toMatchObject({ from: 4 });
  await says(world, { text: 'two', end: done });
  expect(last()).toEqual(['ls', 'over', 'one two']);
});

test('one that has arrived although the line broke goes on by itself', async () => {
  const world = open();
  const { seam, terminal, last } = world;
  terminal.run('ls');
  await breaks(world);
  expect(seam.line.asked('terminal.run')).toEqual([]);
  await says(world, { text: 'one', end: done });
  expect(last()).toEqual(['ls', 'over', 'one']);
});

test('one that may not have arrived runs again only when asked to, as a new one', async () => {
  const world = open();
  const { seam, terminal, last, settled } = world;
  terminal.run('ls');
  const first = seam.line.last('terminal.run').params;
  await breaks(world);
  seam.line.refuse(seam.line.last('terminal.read'), 'not_found');
  await settled();
  expect(last()).toEqual(['ls', 'unsure', '']);
  expect(seam.line.asked('terminal.run')).toEqual([]);
  for (const { id } of terminal.now().runs) terminal.again(id);
  expect(terminal.now().runs).toHaveLength(1);
  expect(seam.line.last('terminal.run').params).toMatchObject({ command: 'ls' });
  expect(seam.line.last('terminal.run').params).not.toEqual(first);
});

test('one that the box has forgotten is lost, and keeps what it had said', async () => {
  const world = open();
  const { seam, terminal, last, settled } = world;
  terminal.run('ls');
  await takes(world);
  await says(world, { text: 'one' });
  seam.line.refuse(seam.line.last('terminal.read'), 'not_found');
  await settled();
  expect(last()).toEqual(['ls', 'lost', 'one']);
});

test('one that is refused was not run, and says why', async () => {
  const world = open();
  const { seam, terminal, settled } = world;
  terminal.run('ls');
  seam.line.refuse(seam.line.last('terminal.run'), 'busy');
  await settled();
  expect(terminal.now().runs).toMatchObject([{ state: 'refused', code: 'busy' }]);
  expect(seam.line.asked('terminal.read')).toEqual([]);
});

test('stop is asked for once, and again only if that did not work', async () => {
  const world = open();
  const { seam, terminal, settled } = world;
  terminal.run('ls');
  terminal.stop();
  expect(seam.line.asked('terminal.stop')).toEqual([]);
  await takes(world);
  terminal.stop();
  terminal.stop();
  expect(seam.line.asked('terminal.stop')).toHaveLength(1);
  expect(terminal.now().runs).toMatchObject([{ isStopping: true }]);
  seam.line.refuse(seam.line.last('terminal.stop'), 'failed');
  await settled();
  expect(terminal.now().runs).toMatchObject([{ isStopping: false }]);
});

test('each place has a terminal of its own, which stays', () => {
  const connection = new Connection(new HandSeam(), { version: '3.0.0' });
  const at = terminals(connection);
  expect(at({ box, session })).toBe(at({ box, session }));
  expect(at({ box })).not.toBe(at({ box, session }));
});

test('it keeps the newest commands only', async () => {
  const world = open();
  const { terminal } = world;
  for (const at of Array.from({ length: 25 }).keys()) terminal.run(`echo ${String(at)}`);
  expect(terminal.now().runs.map(({ command }) => command)).toEqual(
    Array.from({ length: 20 }, (_, at) => `echo ${String(at + 5)}`),
  );
  await world.settled();
});

test('while its box cannot be reached a command is asked for again, as long as the box keeps it', async () => {
  const world = open();
  const { seam, terminal, last, settled } = world;
  const away = async (): Promise<void> => {
    seam.line.refuse(seam.line.last('terminal.read'), 'away');
    await settled();
  };
  vi.setSystemTime(0);
  terminal.run('ls');
  await takes(world);
  await away();
  expect(last()).toEqual(['ls', 'runs', '']);
  expect(seam.line.asked('terminal.read')).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(2000);
  expect(seam.line.asked('terminal.read')).toHaveLength(2);
  await says(world, { text: 'one' });
  expect(last()).toEqual(['ls', 'runs', 'one']);
  vi.setSystemTime(123_000);
  await away();
  expect(last()).toEqual(['ls', 'lost', 'one']);
});

test('while another one runs none is run again, and that one can still be stopped', async () => {
  const world = open();
  const { seam, terminal, settled } = world;
  terminal.run('one');
  await breaks(world);
  seam.line.refuse(seam.line.last('terminal.read'), 'not_found');
  await settled();
  terminal.run('two');
  await takes(world);
  for (const { id } of terminal.now().runs) terminal.again(id);
  expect(terminal.now().runs).toMatchObject([{ state: 'unsure' }, { state: 'runs' }]);
  terminal.stop();
  expect(seam.line.asked('terminal.stop')).toHaveLength(1);
});
