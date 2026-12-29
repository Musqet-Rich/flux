import { spawn } from 'node:child_process';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import type { HandApp } from '../../test/hand-app.ts';
import { tempFolder } from '../../test/temp-folder.ts';

const program = fileURLToPath(new URL('../../test/ask-much.ts', import.meta.url));

test('questions that take much memory once they are read do not fill it', async () => {
  const child = spawn(process.execPath, ['--max-old-space-size=200', program, await tempFolder()], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const taken = JSON.parse(await text(child.stdout)) as number[];
  // One that is being answered, 32 in the room that all lines of a member share, and the one that
  // was too much. That ends the line, and the next has all the room.
  expect(taken).toEqual(Array.from({ length: 4 }, () => 34));
}, 60_000);

const mebibyte = 'x'.repeat(1_048_576);
const ask = (app: HandApp, count: number): void => {
  for (const _ of Array.from({ length: count })) {
    app.request('session.leave', { session: 'x', more: mebibyte.slice(0, 1_000_000) });
  }
};

const waiting = (app: () => HandApp): HandApp => {
  const one = app();
  one.hello();
  one.left();
  return one;
};

test('room that was used is free again, by an answer that left or a line that ended', async () => {
  const { app } = await answersWorld();
  const next = (): HandApp => waiting(() => app({ isHeld: true }));
  const [first, second] = [next(), next()];
  ask(first, 21);
  ask(second, 14);
  // Its turn has come for each of them.
  for (const _ of Array.from({ length: 21 })) first.left();
  ask(first, 21);
  second.gone();
  ask(first, 13);
  expect([first.closed(), second.closed()]).toEqual([0, 0]);
  ask(first, 1);
  expect(first.closed()).toBe(1);
  // One that waits for nothing needs no room.
  const quick = app();
  quick.hello();
  ask(quick, 40);
  expect(quick.closed()).toBe(0);
});

test('of a member that keeps too much the line that keeps the most is ended', async () => {
  const { app, box } = await answersWorld();
  const next = (more: object = {}): HandApp => waiting(() => app({ isHeld: true, ...more }));
  const [hog, honest, stranger] = [next(), next(), next({ id: box.id })];
  ask(hog, 33);
  ask(stranger, 33);
  ask(honest, 3);
  expect([hog.closed(), honest.closed(), stranger.closed()]).toEqual([1, 0, 0]);
  // Twice as much as there was room for before.
  ask(honest, 30);
  expect(honest.closed()).toBe(0);
});

test('the lines of another box count together too', async () => {
  const { app } = await answersWorld();
  const next = (): HandApp => waiting(() => app({ isHeld: true, type: 'full' }));
  const [first, second] = [next(), next()];
  ask(first, 21);
  ask(second, 15);
  expect([first.closed(), second.closed()]).toEqual([1, 0]);
});
