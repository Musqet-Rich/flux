import { expect, test } from 'vitest';

import type { CommandName } from './commands.ts';
import { commands } from './commands.ts';
import golden from './golden/commands.json' with { type: 'json' };

const hour = 3_600_000;

test.each(golden.commands)('$name', ({ of, value, good }) => {
  expect(commands.has(of)).toBe(true);
  expect(commands.understands(of as CommandName, value)).toBe(good);
});

test('there is an example of every command', () => {
  const named = new Set(golden.commands.map(({ of }) => of));
  expect([...named].toSorted()).toEqual([...commands.all].toSorted());
});

test('an unknown name is no command', () => {
  expect(commands.has('box.dance')).toBe(false);
  expect(commands.has('constructor')).toBe(false);
});

test('how long a command may wait', () => {
  expect(commands.lifetime('session.stop', 'app')).toBe(hour / 30);
  expect(commands.lifetime('session.stop', 'session')).toBe(hour / 30);
  expect(commands.lifetime('worktree.remove', 'app')).toBe(hour / 6);
  expect(commands.lifetime('session.move', 'session')).toBe(hour / 6);
  expect(commands.lifetime('session.send', 'session')).toBe(24 * hour);
  expect(commands.lifetime('session.send', 'app')).toBe(7 * 24 * hour);
  expect(commands.lifetime('session.open', 'app')).toBe(7 * 24 * hour);
  expect(commands.lifetime('box.update', 'app')).toBe(7 * 24 * hour);
});

test('a cancel lives as long as what it cancels', () => {
  const longest = Math.max(
    ...commands.all.map((name) => commands.lifetime(name as CommandName, 'app')),
  );
  expect(commands.lifetime('cancel', 'app')).toBe(longest);
  expect(commands.lifetime('cancel', 'session')).toBe(commands.lifetime('session.send', 'session'));
});
