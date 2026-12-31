// @full-writes
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { handUpdate, nextVersion as next } from '../../test/hand-update.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { type UpdatingBox, updatingBox } from '../../test/updating-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// fluxd is killed between any two steps of an update. With "Always ask" the person is asked after a crash,
// and not after an update.

const old = '3.0.0-rc.1';
const program = fileURLToPath(new URL('../../test/box-until-killed.ts', import.meta.url));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

const killed = async (...at: readonly string[]): Promise<{ box: UpdatingBox; folder: string }> => {
  const folder = await tempFolder();
  const child = spawn(process.execPath, [program, folder, old, ...at], { stdio: 'inherit' });
  // Or one that is never killed, because of a fault, would go on after its test.
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  await once(child, 'exit');
  expect(child.signalCode).toBe('SIGKILL');
  return {
    folder,
    box: await updatingBox(
      folder,
      scriptedAgent(() => []),
    ),
  };
};
const isAsked = (box: UpdatingBox): boolean =>
  box.state(box.session('endless') ?? '')?.why === 'away';

test.each([
  ['before', 'find'],
  ['after', 'find'],
  ['before', 'place'],
  ['after', 'place'],
  // The mark is there by then.
  ['before', 'switch'],
])('killed %s `%s`: the old one starts and counts as crashed', async (...at) => {
  const { box, folder } = await killed(...at);
  expect(existsSync(join(folder, 'switched'))).toBe(false);
  const hand = handUpdate();
  await box.start(old, hand.here);
  await expect.poll(() => isAsked(box)).toBe(true);
  expect(box.said()?.state).toBe('failed');
  // The next beat of its clock takes the mark away.
  await vi.advanceTimersByTimeAsync(5000);
  expect(box.mark()).toBeUndefined();
  // It does not go on with it by itself: whoever wants to go back would find an update under way.
  expect(hand.did).toEqual([]);
  // And the next one works.
  box.update({ now: true });
  await hand.until('restart');
  expect(box.mark()).toBe(`${next}\n`);
  expect(box.faults).toEqual([]);
});

test.each([
  ['after', 'switch'],
  ['before', 'restart'],
])('killed %s `%s`: the new one starts, and nobody is asked', async (...at) => {
  const { box, folder } = await killed(...at);
  expect(existsSync(join(folder, 'switched'))).toBe(true);
  const hand = handUpdate();
  await box.start(next, hand.here);
  await expect.poll(box.mark).toBeUndefined();
  expect(isAsked(box)).toBe(false);
  expect(box.said()).toMatchObject({ state: 'updated', version: next });
  box.update();
  await hand.until('restart');
  expect(box.faults).toEqual([]);
});

test('the new one never came up and the operator went back: nobody is asked, and a crash after that asks', async () => {
  const { box } = await killed('after', 'switch');
  const hand = handUpdate();
  const went = { from: next, since: Number.MAX_SAFE_INTEGER };
  hand.went = went;
  const end = await box.start(old, hand.here, went);
  await expect.poll(box.mark).toBeUndefined();
  expect(isAsked(box)).toBe(false);
  expect(box.said()).toMatchObject({ state: 'taken_back', version: next, why: null });
  await end();
  await box.start(old, hand.here, went);
  await expect.poll(() => isAsked(box)).toBe(true);
  expect(box.said()?.state).toBe('taken_back');
  expect(box.faults).toEqual([]);
});
