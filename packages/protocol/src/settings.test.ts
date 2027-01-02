import { expect, test } from 'vitest';

import { carryOver } from './carry-over.ts';
import { settings } from './settings.ts';

const box = 'boxA-boxA_boxA-boxA_01';
const other = 'boxB-boxB_boxB-boxB_02';

// Name, what it stands for, and whether it has an asterisk in 4-session-life, 3.8.
const names = [
  ['send', { sort: 'send' }, false],
  ['away', { sort: 'away' }, true],
  ['settle-after', { sort: 'settle-after' }, true],
  ['compact-at', { sort: 'compact-at' }, true],
  ['team-limit', { sort: 'team-limit' }, false],
  ['remove-merged-worktrees', { sort: 'remove-merged-worktrees' }, true],
  ['keep-details', { sort: 'keep-details' }, true],
  ['notifications', { sort: 'notifications' }, false],
  ['theme', { sort: 'theme' }, false],
  ['instructions', { sort: 'instructions' }, true],
  ['director', { sort: 'director' }, false],
  ['relays', { sort: 'relays' }, true],
  ['model/claude', { sort: 'model', of: 'claude' }, true],
  ['effort/claude', { sort: 'effort', of: 'claude' }, true],
  ['price/pi/maker/large', { sort: 'price', of: 'pi/maker/large' }, true],
  ['required/queue-2', { sort: 'required', of: 'queue-2' }, true],
  [`box/${box}/name`, { sort: 'name', box }, true],
  [`box/${box}/current`, { sort: 'current', box }, true],
  [`box/${box}/next`, { sort: 'next', box }, true],
  [`box/${box}/go-back`, { sort: 'go-back', box }, true],
  [`box/${box}/go-back-from-api`, { sort: 'go-back-from-api', box }, true],
  [`box/${box}/sign-in/h1`, { sort: 'sign-in', box, of: 'h1' }, true],
] as const;

const defaultsOf = (type: 'full' | 'limited') =>
  names.map(([, { sort }]) => [sort, settings.resolve(sort, null, type)]);

test.each(names)('%s', (name, reads, toLimited) => {
  expect(settings.readName(name)).toEqual(reads);
  expect(settings.writeName(reads)).toBe(name);
  expect(settings.goesTo(name, box)).toBe(toLimited);
});

test('any other name is no setting of 3.0', () => {
  for (const name of [
    '',
    'sound',
    'constructor',
    '__proto__',
    'model',
    'model/',
    'model/a/b',
    'price/claude',
    'name',
    'send/x',
    'required',
    'box/x/current',
    `box/${box}`,
    `box/${box}/send`,
    `box/${box}/name/x`,
    `box/${box}-current`,
    `box/${box}/sign-in`,
    `box/${box}/sign-in/`,
    `box/${box}/sign-in/a/b`,
    'sign-in/h1',
  ]) {
    expect(settings.readName(name)).toBeUndefined();
    expect(settings.understands(name, null)).toBe(false);
    expect(settings.goesTo(name, box)).toBe(false);
    expect(settings.onlyApp(name)).toBe(false);
  }
});

test("a limited member never gets another box's settings", () => {
  expect(settings.goesTo(`box/${other}/current`, box)).toBe(false);
  expect(settings.goesTo(`box/${other}/name`, box)).toBe(false);
  expect(settings.goesTo(`box/${other}/sign-in/h1`, box)).toBe(false);
});

test('only an app sets the Director, names a box and answers about a sign-in', () => {
  const guarded = names.filter(([name]) => settings.onlyApp(name)).map(([, { sort }]) => sort);
  expect(guarded).toEqual(['director', 'name', 'sign-in']);
});

test('null is understood for every setting, and a choice from a later version is not', () => {
  expect(settings.understands('send', null)).toBe(true);
  expect(settings.understands('send', 'queue')).toBe(true);
  expect(settings.understands('send', 'whisper')).toBe(false);
});

test('defaults are those of the design', () => {
  const full = {
    send: 'steer',
    away: 'ask-after-24h',
    'settle-after': 3,
    'compact-at': 200_000,
    'team-limit': 8,
    'remove-merged-worktrees': true,
    'keep-details': 90,
    notifications: {
      'needs-you': true,
      idle: false,
      done: false,
      'work-stops': true,
      quiet: null,
      'muted-until': null,
    },
    theme: { mode: 'system', colours: null },
    instructions: null,
    director: null,
    relays: null,
    model: null,
    effort: null,
    price: null,
    required: false,
    name: null,
    current: null,
    next: null,
    'go-back': false,
    'go-back-from-api': true,
    'sign-in': null,
  };
  expect(Object.fromEntries(defaultsOf('full'))).toEqual(full);
  expect(Object.fromEntries(defaultsOf('limited'))).toEqual({ ...full, 'go-back': true });
});

test('the value in force, or the default if it is missing or makes no sense', () => {
  expect(settings.resolve('send', 'queue', 'full')).toBe('queue');
  expect(settings.resolve('send', 'whisper', 'full')).toBe('steer');
  expect(settings.resolve('go-back', false, 'limited')).toBe(false);
  expect(settings.resolve('price', { input: 3 }, 'full')).toEqual({ input: 3 });
});

test('a field that is missing or null is at its own default', () => {
  expect(settings.resolve('theme', { mode: null, later: 1 }, 'full')).toEqual({
    mode: 'system',
    colours: null,
    later: 1,
  });
  expect(settings.resolve('notifications', { idle: true }, 'full')).toEqual({
    'needs-you': true,
    idle: true,
    done: false,
    'work-stops': true,
    quiet: null,
    'muted-until': null,
  });
});

test('a theme without a colour the old one had leaves it to Flux', () => {
  const before = { colours: { light: { text: 'black', accent: 'red' }, dark: {} } };
  const change = { colours: { light: { text: 'grey', accent: null }, dark: {} } };
  const after = carryOver.intoChanged(before, change);
  expect(settings.understands('theme', after)).toBe(true);
  expect(settings.resolve('theme', after, 'full')).toEqual({ mode: 'system', ...change });
});
