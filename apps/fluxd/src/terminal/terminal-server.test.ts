import { once } from 'node:events';
import { statSync } from 'node:fs';
import { connect } from 'node:net';
import { join } from 'node:path';
import { beforeEach, expect, test, vi } from 'vitest';

import { atTerminal } from '../../test/at-terminal.ts';
import { cutTerminal } from '../../test/cut-terminal.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { CommandFailedError } from './command-failed-error.ts';
import type { TerminalOptions } from './terminal-server.ts';
import { terminalServer } from './terminal-server.ts';

let folder = '';
let run: TerminalOptions['run'];
let close: () => void;
const fault = vi.fn<(error: unknown) => void>();
beforeEach(async () => {
  folder = await tempFolder();
  fault.mockClear();
  run = () => Promise.resolve();
  close = await terminalServer({ folder, run: (...given) => run(...given), fault });
  return () => {
    close();
  };
});

// Sends the first text, and each other one when something came back. Gives all that came until the
// socket closes.
const raw = async (first: string, ...later: string[]): Promise<string> => {
  const socket = connect(join(folder, 'terminal.sock'));
  let got = '';
  const closed = Promise.withResolvers<void>();
  socket.setEncoding('utf8');
  socket.on('data', (text: string) => {
    got += text;
    socket.write(later.shift() ?? '');
  });
  socket.on('error', () => {});
  socket.on('close', () => {
    closed.resolve();
  });
  socket.write(first);
  await closed.promise;
  return got;
};

const lines = (...messages: readonly object[]): string =>
  messages.map((message) => `${JSON.stringify(message)}\n`).join('');

test('is open to this user only', () => {
  expect(statSync(join(folder, 'terminal.sock')).mode % 0o1000).toBe(0o600);
});

test('says and asks, and ends well', async () => {
  run = async (command, terminal) => {
    terminal.say(command.type);
    terminal.say(`it was ${await terminal.ask('Which? ')}`);
  };
  const at = atTerminal(folder, 'members');
  await at.answer('Which? ', 'the red one');
  expect(await at.code).toBe(0);
  expect(at.screen()).toBe('members\nWhich? it was the red one\n');
});

test('what was typed before a question is no answer to it', async () => {
  const typed = Promise.withResolvers<void>();
  run = async (_, terminal) => {
    terminal.say('wait');
    await typed.promise;
    terminal.say(`got ${await terminal.ask('Sure? ')}`);
  };
  const at = atTerminal(folder, 'members');
  await at.until('wait');
  at.type('yes');
  typed.resolve();
  await at.answer('Sure? ', 'no');
  await at.code;
  expect(at.screen()).toContain('got no');
});

test('an answer to another question is none', async () => {
  run = async (_, terminal) => {
    const first = await terminal.ask('1');
    terminal.say(`${first} ${await terminal.ask('2')}`);
  };
  const got = await raw(
    lines({ args: ['members'] }),
    lines({ to: 2, answer: 'early' }, { to: 1, answer: 'one' }),
    lines(
      { to: 1, answer: 'late' },
      { answer: 'none' },
      { to: 2, answer: 5 },
      { to: 2, answer: 'two' },
    ),
  );
  expect(got).toContain('{"say":"one two",');
});

test('when the terminal goes, its command hears of it and gets no answer', async () => {
  const seen = Promise.withResolvers<unknown[]>();
  run = async (_, terminal) => {
    const answer = await terminal.ask('Sure? ');
    seen.resolve([answer, terminal.gone.aborted, await terminal.ask('Really? ')]);
  };
  await cutTerminal(folder, 'members');
  expect(await seen.promise).toEqual([undefined, true, undefined]);
});

test('of several lines at once only the first is an answer', async () => {
  run = async (_, terminal) => {
    terminal.say(`got ${await terminal.ask('1')}`);
    terminal.say(`got ${await terminal.ask('2')}`);
  };
  const at = atTerminal(folder, 'members');
  await at.answer('1', 'one\ntwo');
  await at.answer('2', 'three');
  await at.code;
  expect(at.screen()).toBe('1got one\n2got three\n');
});

test('says a text of any length whole', async () => {
  const long = '\u{1F642}\u0001"'.repeat(100_000);
  run = async (_, terminal) => {
    terminal.say(long);
    terminal.say('');
    await terminal.ask('Sure? ');
  };
  const at = atTerminal(folder, 'members');
  await at.answer('Sure? ', 'yes');
  expect(await at.code).toBe(0);
  expect(at.screen() === `${long}\n\nSure? `).toBe(true);
});

test('cuts a long text between letters, not within one', async () => {
  run = (_, terminal) => {
    terminal.say(`a${'\u{1F642}'.repeat(10_000)}`);
    return Promise.resolve();
  };
  const said = (await raw(lines({ args: ['members'] })))
    .split('\n')
    .filter((line) => line.includes('"say"'))
    .map((line) => (JSON.parse(line) as { say: string }).say);
  expect(said.length).toBeGreaterThan(1);
  expect(said.every((part) => part.isWellFormed())).toBe(true);
});

test('a line that breaks while fluxd writes does it no harm', async () => {
  const written = Promise.withResolvers<void>();
  run = async (_, terminal) => {
    const gone = once(terminal.gone, 'abort');
    terminal.say('x'.repeat(10_000_000));
    written.resolve();
    await gone;
  };
  const cut = cutTerminal(folder, 'members');
  await Promise.all([cut, written.promise]);
  run = () => Promise.resolve();
  expect(await atTerminal(folder, 'members').code).toBe(0);
});

test('needs nobody at the keyboard as long as nothing is asked', async () => {
  const left = Promise.withResolvers<void>();
  run = async (_, terminal) => {
    terminal.say('one');
    await left.promise;
    terminal.say('two');
  };
  const at = atTerminal(folder, 'members');
  await at.until('one');
  at.leave();
  left.resolve();
  expect(await at.code).toBe(0);
  expect(at.screen()).toBe('one\ntwo\n');
});

test.each([
  ['before', ''],
  ['after', 'Sure? '],
])('ends a command that asks when the keyboard is gone %s the question', async (_, seen) => {
  const over = Promise.withResolvers<unknown>();
  run = async (command, terminal) => {
    over.resolve(await terminal.ask('Sure? '));
  };
  const at = atTerminal(folder, 'members');
  await at.until(seen);
  at.leave();
  expect(await at.code).toBe(1);
  expect(at.complaints).toEqual(['it asks something, and nobody is there to answer']);
  expect(await over.promise).toBeUndefined();
});

test('what cannot be done is said there, below an open question', async () => {
  run = (_, terminal) => {
    void terminal.ask('Sure? ');
    return Promise.reject(new CommandFailedError('too late'));
  };
  const at = atTerminal(folder, 'members');
  expect(await at.code).toBe(1);
  expect(at.complaints).toEqual(['too late']);
  expect(at.screen()).toBe('Sure? \n');
  expect(fault).not.toHaveBeenCalled();
});

test('a fault of fluxd is told where it runs, and not at the terminal', async () => {
  const error = new TypeError('of a private thing');
  run = () => Promise.reject(error);
  const at = atTerminal(folder, 'members');
  expect(await at.code).toBe(1);
  expect(at.complaints).toEqual(['something went wrong in the fluxd that runs']);
  expect(fault).toHaveBeenCalledExactlyOnceWith(error);
});

test('a command that this fluxd does not know is refused', async () => {
  const at = atTerminal(folder, 'fly');
  expect(await at.code).toBe(1);
  expect(at.complaints[0]).toContain('does not know this command');
});

test.each(['nonsense\n', '5\n', 'null\n', 'x'.repeat(70_000)])(
  'closes on what is no message, and goes on',
  async (text) => {
    expect(await raw(text)).toBe('');
    expect(await atTerminal(folder, 'members').code).toBe(0);
  },
);

test.each([5, {}, 'members', ['members', 5], [['members']]])(
  'takes no command from %j',
  async (args) => {
    const did = vi.fn<TerminalOptions['run']>(() => Promise.resolve());
    run = did;
    expect(await raw(lines({ args }))).toContain('does not know this command');
    expect(did).not.toHaveBeenCalled();
  },
);

test('after what is no message nothing more is taken from that line', async () => {
  const did = vi.fn<TerminalOptions['run']>(() => Promise.resolve());
  run = did;
  expect(await raw(`nonsense\n${lines({ args: ['members'] })}`)).toBe('');
  expect(did).not.toHaveBeenCalled();
});

test('when fluxd stops, the terminal says so and the command ends', async () => {
  const over = Promise.withResolvers<unknown>();
  run = async (_, terminal) => {
    over.resolve(await terminal.ask('Sure? '));
  };
  const at = atTerminal(folder, 'members');
  await at.until('Sure? ');
  close();
  expect(await at.code).toBe(1);
  expect(at.complaints).toEqual([
    'the line to the fluxd that runs broke before this was done. It may have been stopped. `fluxd members` shows what counts now.',
  ]);
  expect(await over.promise).toBeUndefined();
  const after = atTerminal(folder, 'members');
  expect(await after.code).toBe(1);
  expect(after.complaints).toEqual([
    `no fluxd is running on ${folder}. Start one with \`fluxd\` and try again.`,
  ]);
});

test('a data folder whose name leaves no room for the socket is refused in plain words', async () => {
  const deep = join(folder, 'x'.repeat(100));
  await expect(terminalServer({ folder: deep, run, fault })).rejects.toThrow('is too long');
});

test('so is one in which no socket can be made', async () => {
  const gone = join(folder, 'gone');
  await expect(terminalServer({ folder: gone, run, fault })).rejects.toThrow(
    /cannot work in .*gone: E[A-Z]+$/u,
  );
});

test('a fault that comes of the closing itself is not told', async () => {
  const closed = Promise.withResolvers<void>();
  const over = Promise.withResolvers<void>();
  run = async (_, terminal, tell) => {
    terminal.say('wait');
    await closed.promise;
    tell(new TypeError('database is not open'));
    over.resolve();
    throw new TypeError('database is not open');
  };
  const at = atTerminal(folder, 'members');
  await at.until('wait');
  close();
  closed.resolve();
  await Promise.all([over.promise, at.code]);
  expect(fault).not.toHaveBeenCalled();
});
