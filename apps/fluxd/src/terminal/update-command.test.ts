import { beforeEach, expect, test, vi } from 'vitest';

import { type AtTerminal, atTerminal } from '../../test/at-terminal.ts';
import { found, nextVersion as version, notPlaced } from '../../test/hand-update.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { aSession, type UpdateWorld, updateWorld } from '../../test/update-world.ts';
import { askAtWork } from '../remove/ask-at-work.ts';
import { terminalServer } from './terminal-server.ts';
import { type UpdateCommandParts, updateCommand } from './update-command.ts';

// `fluxd update`, over the real socket.

const fault = vi.fn<(error: unknown) => void>();
let world: UpdateWorld;
let folder: string;

const serve = async (updates?: UpdateCommandParts['updates']): Promise<() => void> => {
  folder = await tempFolder();
  return terminalServer({
    folder,
    run: async (command, terminal) => {
      expect.assert(command.type === 'update' || command.type === 'at-work');
      await updateCommand(terminal, command, { updates, store: world.log.store });
    },
    fault,
  });
};
beforeEach(async () => {
  fault.mockClear();
  world = await updateWorld();
  return serve(world.updates);
});

const type = (...args: readonly string[]): AtTerminal => atTerminal(folder, 'update', ...args);
const paused = (): Promise<void> => expect.poll(() => world.updates.isPaused).toBe(true);

test('it says each step, and that fluxd ends now', async () => {
  const at = type();
  expect(await at.code).toBe(0);
  expect(at.screen()).toBe(
    [
      'Looking for a newer version.',
      `Loading ${version} and checking it. It goes on if you close this terminal.`,
      `${version} is in force. fluxd ends now, and its service starts it again in some seconds.\n`,
    ].join('\n'),
  );
  expect(world.hand.did).toContain('switch');
});

test('it says for what it waits, and `--now` in another terminal has it go on', async () => {
  world.log.store.append([
    {
      kind: 'session.created',
      session: aSession,
      body: { agent: 'claude', title: 'Mend the door', message: { text: 'hello' } },
    },
  ]);
  world.atWork = [aSession, ...Array.from({ length: 11 }, (_, at) => `${aSession}${at}`)];
  const at = type();
  await paused();
  const screen = await at.until('carry on after it.');
  expect(screen).toContain('Waiting for 12 sessions at work, until ');
  expect(screen).toContain('No new turn begins meanwhile.');
  expect(screen).toContain('Mend the door');
  expect(screen).toContain(`  ${aSession}8\n  and 2 more\n`);
  const second = type();
  expect(await second.code).toBe(1);
  expect(second.complaints).toEqual([`an update to ${version} is under way already.`]);
  const third = type('--now');
  expect(await third.code).toBe(0);
  expect(third.screen()).toContain('does not wait any more');
  expect(await at.code).toBe(0);
});

test('it says that something newer still was left out, as it is not signed', async () => {
  world.hand.finding = { ...found, newerNotTrusted: true };
  const at = type();
  expect(await at.code).toBe(0);
  expect(at.screen()).toContain('Something that calls itself newer still is not signed');
  expect(world.said()).toMatchObject({ state: 'restarting', passedOver: true });
});

test('it says that this is the one that the box was taken back from, and takes it', async () => {
  world.hand.went = { from: version, since: 0 };
  const at = type();
  expect(await at.code).toBe(0);
  expect(at.screen()).toContain(`${version} is the one that this box was taken back from.`);
  expect(world.said()).toMatchObject({ state: 'restarting', takenBack: true });
});

test('it goes on if the terminal is closed', async () => {
  world.atWork = [aSession];
  const at = type();
  await paused();
  at.leave();
  world.updates.hurry();
  await world.hand.until('restart');
  expect(world.said()?.state).toBe('restarting');
});

test('one that fails says why, and ends with 1', async () => {
  world.hand.placing = notPlaced('There is no room for it.');
  const at = type();
  expect(await at.code).toBe(1);
  expect(at.complaints).toEqual([
    'it was not updated, and goes on as it is. There is no room for it.',
  ]);
});

test('there is nothing newer', async () => {
  world.hand.finding = { ok: false, why: 'none' };
  const at = type();
  expect(await at.code).toBe(0);
  expect(at.screen()).toContain('There is no newer version.\n');
});

test('not run as a service, the person is told to start fluxd again', async () => {
  world = await updateWorld(false);
  await serve(world.updates);
  const at = type();
  expect(await at.code).toBe(0);
  expect(at.screen()).toContain('goes on as it is: stop it and start it again.');
});

test('a fluxd that cannot be updated, or that is ending, says so', async () => {
  await world.updates.close();
  const ending = type();
  expect(await ending.code).toBe(1);
  expect(ending.complaints).toEqual(['fluxd is ending.']);
  await serve();
  const never = type();
  expect(await never.code).toBe(1);
  expect(never.complaints).toEqual(['this fluxd cannot be updated.']);
});

test('`fluxd remove` is told which sessions are at work, and does nothing by that', async () => {
  expect(await askAtWork(folder)).toEqual([]);
  world.atWork = [aSession, `${aSession}2`];
  expect(await askAtWork(folder)).toEqual([aSession, `${aSession}2`]);
  expect(world.hand.did).toEqual([]);
  await serve();
  expect(await askAtWork(folder)).toBeUndefined();
  expect(await askAtWork(`${folder}/none`)).toBeUndefined();
});
