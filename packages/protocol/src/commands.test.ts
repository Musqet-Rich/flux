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

// Command, from an app, from a session.
const [stop, box, day, week] = [hour / 30, hour / 6, 24 * hour, 7 * 24 * hour];
const lifetimes = [
  ['session.open', week, day],
  ['session.send', week, day],
  ['session.stop', stop, stop],
  ['session.continue', box, box],
  ['session.clear', box, box],
  ['session.compact', box, box],
  ['session.move', box, box],
  ['session.take', box, box],
  ['session.model', week, day],
  ['queue.edit', week, week],
  ['queue.remove', week, week],
  ['queue.now', week, week],
  ['session.update', box, box],
  ['task.stop', box, box],
  ['worktree.remove', box, box],
  ['box.update', week, week],
  ['cancel', week, day],
] as const;

test.each(lifetimes)('how long %s may wait', (name, app, session) => {
  expect(commands.lifetime(name, 'app')).toBe(app);
  expect(commands.lifetime(name, 'session')).toBe(session);
});

test('the lifetime of every command is there', () => {
  expect(lifetimes.map(([name]) => name).toSorted()).toEqual(commands.all.toSorted());
});

test('a cancel lives as long as what it cancels', () => {
  const longest = Math.max(
    ...commands.all.map((name) => commands.lifetime(name as CommandName, 'app')),
  );
  expect(commands.lifetime('cancel', 'app')).toBe(longest);
  expect(commands.lifetime('cancel', 'session')).toBe(commands.lifetime('session.send', 'session'));
});
