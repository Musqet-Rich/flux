// @full-writes
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import type { PlainBox } from '../../test/plain-box.ts';
import { filesOf, plainBox } from '../../test/plain-box.ts';
import { dataCommand } from './data-command.ts';

let box: PlainBox;
beforeEach(async () => {
  box = await plainBox();
});

const typed = (...args: readonly string[]): string => {
  let screen = '';
  const command = dataCommand.read(['data', ...args]);
  if (command === undefined) throw new TypeError('this is no command');
  dataCommand.run(command, {
    env: { FLUXD_DATA: box.folder },
    home: join(box.around, 'home'),
    print: (text) => {
      screen += text;
    },
    warn: (sentence) => {
      screen += `! ${sentence}\n`;
    },
  });
  return screen.replaceAll(box.around, '').replaceAll(/\/\S*(?=\/data)/gu, '');
};

test.each([
  [['data'], { type: 'show' }],
  [['data', 'aside'], { type: 'aside' }],
  [['data', 'back'], { type: 'back' }],
  [['data', 'back', 'data.aside-1'], { type: 'back', name: 'data.aside-1' }],
  [[], undefined],
  [['members'], undefined],
  [['data', 'remove'], undefined],
  [['data', 'aside', 'now'], undefined],
  [['data', 'back', 'data.aside-1', 'now'], undefined],
])('%j', (args, command) => {
  expect(dataCommand.read(args)).toEqual(command);
});

test('looking makes nothing, and neither does setting aside what is not there', () => {
  const nothing = 'The data folder is /data.\nNothing was set aside from it.\n';
  expect(typed()).toBe(nothing);
  expect(typed('aside')).toBe(nothing);
  expect(existsSync(box.folder)).toBe(false);
});

test('there and back, each with the line to type next', () => {
  box.put(filesOf('one', '1\n'));
  const there = typed('aside');
  expect(there).toContain('Set aside in /data.aside-1.');
  expect(there).toContain('its agents may still run');
  expect(there).toContain('To go back, stop fluxd and type: fluxd data back\n');
  expect(typed('aside')).toContain('There is no box in /data');
  expect(typed()).toContain('Set aside beside it, the last one first:\n  data.aside-1\n');
  const back = typed('back', 'data.aside-1');
  expect(back).toContain('The box from /data.aside-1 is back in /data.');
  expect(back).not.toContain('What was there');
  expect(box.files()).toEqual(filesOf('one', '1\n'));
});

test.each([
  ['darwin', true],
  ['linux', false],
] as const)('on %s the way back names the service: %j', (platform, isNamed) => {
  box.put(filesOf('one', '1\n'));
  let screen = '';
  dataCommand.run(
    { type: 'aside' },
    {
      env: { FLUXD_DATA: box.folder },
      home: box.around,
      platform,
      warn: () => {},
      print: (text) => {
        screen += text;
      },
    },
  );
  const lines = '\n  fluxd service remove\n  fluxd data back\n  fluxd service install\n';
  expect(screen.includes(lines)).toBe(isNamed);
  // The new service takes it from there.
  expect(screen).toContain('Set FLUXD_DATA to ');
});

test('going back says where the one is that was there until now', () => {
  box.put({ ...filesOf('one', '1\n'), ...filesOf('two', '1\n', 'data.aside-1') });
  expect(typed('back')).toContain('What was there until now is set aside in /data.aside-2.');
});

test('only `back` goes past what was written there since', () => {
  box.put({ ...filesOf('one', '1\n', 'data.aside-1'), 'data/notes/late.md': 'late' });
  expect(() => typed('aside')).toThrow('`fluxd data back` puts the last box back');
  expect(typed('back')).toContain('is set aside in /data.aside-2.');
});

test('one that was cut off is brought to its end first, and is not said to be lost', () => {
  box.put({ ...filesOf('one', '1\n'), 'data/moving': '{"out":"data.aside-1"}' });
  const screen = typed('aside');
  expect(screen).toContain('is set aside in /data.aside-1.');
  expect(screen).toContain('There is no other box in /data, so nothing more was moved.');
});

test('it says that a move was cut off, and the next command goes on with it', () => {
  box.put({ ...filesOf('one', '1\n'), 'data/moving': '{"out":"data.aside-1"}' });
  expect(typed()).toContain('Its data was being moved when that was cut off.');
  expect(typed('back')).toContain('! a move of data was cut off, and is done now.');
  expect(box.files()).toEqual(filesOf('one', '1\n'));
});
