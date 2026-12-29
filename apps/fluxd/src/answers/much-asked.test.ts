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
  // was too much.
  expect(taken).toEqual([34, ...Array.from({ length: 15 }, () => 2)]);
}, 60_000);

const mebibyte = 'x'.repeat(1_048_576);
const ask = (app: HandApp, count: number): void => {
  for (const _ of Array.from({ length: count })) {
    app.request('session.leave', { session: 'x', more: mebibyte.slice(0, 1_000_000) });
  }
};

test('room that was used is free again, by an answer that left or a line that ended', async () => {
  const { app } = await answersWorld();
  const [first, second, third] = [app({ isHeld: true }), app({ isHeld: true }), app()];
  for (const one of [first, second, third]) one.hello();
  first.left();
  second.left();
  ask(first, 21);
  ask(second, 14);
  expect([first.closed(), second.closed()]).toEqual([0, 0]);
  // Its turn has come for each of them.
  for (const _ of Array.from({ length: 21 })) first.left();
  ask(first, 21);
  expect(first.closed()).toBe(0);
  second.gone();
  ask(first, 13);
  expect(first.closed()).toBe(0);
  ask(first, 1);
  expect(first.closed()).toBe(1);
  // One that waits for nothing needs no room.
  ask(third, 40);
  expect(third.closed()).toBe(0);
});
