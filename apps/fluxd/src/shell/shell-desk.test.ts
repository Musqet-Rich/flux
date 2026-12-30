import type { Method, Requests } from '@flux/protocol';
import { mkdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';

import type { AnswersWorld } from '../../test/answers-world.ts';
import { answersWorld } from '../../test/answers-world.ts';
import { person } from '../../test/people.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import type { ShellDesk } from './shell-desk.ts';
import { shellDesk } from './shell-desk.ts';
import type { ShellLimits } from './shell-limits.ts';
import { shellLimits } from './shell-limits.ts';

interface World extends AnswersWorld {
  home: string;
  desk: ShellDesk;
  // The ids of two apps.
  phone: string;
  laptop: string;
}

const deskWorld = async (limits: Partial<ShellLimits> = {}): Promise<World> => {
  const world = await answersWorld();
  const home = await tempFolder();
  const { box, store } = world;
  const from = { self: box.id, store, members: box.members, reposFolder: home, home };
  const env = { PATH: '/usr/bin:/bin', FLUX_SECRET: 'x' };
  const desk = shellDesk({ ...from, env, limits: { ...shellLimits, ...limits } });
  onTestFinished(desk.close);
  const [phone, laptop] = [await person(), await person()];
  await box.members.add({ key: phone.key, type: 'app', name: undefined });
  await box.members.add({ key: laptop.key, type: 'app', name: undefined });
  return { ...world, home, desk, phone: phone.id, laptop: laptop.id };
};

const ask = async <M extends Method>(
  { desk, phone }: World,
  method: M,
  params: Requests[M]['params'],
  app = phone,
): Promise<Requests[M]['result'] | string | undefined> => {
  const answered = desk.asks(app)[method]?.(params);
  if (answered === undefined) return undefined;
  const all = 'later' in answered ? await answered.later : answered;
  return 'error' in all ? all.error.code : all.parts[0];
};

// All that a command says, as an app reads it.
const whole = async (world: World, id: string, app = world.phone, had = ''): Promise<string> => {
  const said = await ask(world, 'terminal.read', { id, from: had.length }, app);
  if (typeof said !== 'object') throw new TypeError(`refused: ${String(said)}`);
  return said.end ? had + said.text : whole(world, id, app, had + said.text);
};

const inFolder = ({ append, session }: World, folder: string | null): void => {
  append({
    kind: 'session.state',
    session,
    term: 1,
    body: { run: 'finished', doing: 'none', folder },
  });
};

test('a command runs in the folder of its session, or in that of the repos', async () => {
  const world = await deskWorld();
  const { session, home } = world;
  const other = await tempFolder();
  inFolder(world, other);
  await ask(world, 'terminal.run', { id: 'a', command: 'pwd -P' });
  await ask(world, 'terminal.run', { id: 'b', session, command: 'pwd -P' });
  expect(await whole(world, 'a')).toBe(`${await realpath(home)}\n`);
  expect(await whole(world, 'b')).toBe(`${await realpath(other)}\n`);
  expect(await ask(world, 'terminal.where', { session })).toEqual({ folder: other });
});

test('a folder in the home folder is told as people write it', async () => {
  const world = await deskWorld();
  const { home, session } = world;
  await mkdir(join(home, 'shop'));
  inFolder(world, join(home, 'shop'));
  expect(await ask(world, 'terminal.where', {})).toEqual({ folder: '~' });
  expect(await ask(world, 'terminal.where', { session })).toEqual({ folder: '~/shop' });
});

test.each([
  ['is not made yet', null],
  ['is gone', '/not/there'],
])('a session whose folder %s runs nothing', async (_, folder) => {
  const world = await deskWorld();
  const { session } = world;
  inFolder(world, folder);
  expect(await ask(world, 'terminal.where', { session })).toBe('no_folder');
  expect(await ask(world, 'terminal.run', { id: 'a', session, command: 'ls' })).toBe('no_folder');
  expect(await ask(world, 'terminal.read', { id: 'a', from: 0 })).toBe('not_found');
});

test('a session that is not here runs nothing', async () => {
  const world = await deskWorld();
  const session = `${world.box.id}-nobody`;
  expect(await ask(world, 'terminal.where', { session })).toBe('not_found');
  expect(await ask(world, 'terminal.run', { id: 'a', session, command: 'ls' })).toBe('not_found');
});

test('the same command asked for twice runs once, also after its end', async () => {
  const world = await deskWorld();
  const run = { id: 'a', command: 'echo x >> runs; cat runs' };
  expect(await ask(world, 'terminal.run', run)).toEqual({});
  expect(await ask(world, 'terminal.run', run)).toEqual({});
  expect(await whole(world, 'a')).toBe('x\n');
  expect(await ask(world, 'terminal.run', run)).toEqual({});
  expect(await whole(world, 'a')).toBe('x\n');
});

test('an app has one command at a time at each place', async () => {
  const world = await deskWorld();
  const { session, home } = world;
  inFolder(world, home);
  const command = 'sleep 1000';
  expect(await ask(world, 'terminal.run', { id: 'a', command })).toEqual({});
  expect(await ask(world, 'terminal.run', { id: 'b', command })).toBe('busy');
  expect(await ask(world, 'terminal.run', { id: 'c', session, command })).toEqual({});
  expect(await ask(world, 'terminal.run', { id: 'd', command }, world.laptop)).toEqual({});
  await ask(world, 'terminal.stop', { id: 'a' });
  await whole(world, 'a');
  expect(await ask(world, 'terminal.run', { id: 'b', command: 'true' })).toEqual({});
});

test('a folder has a command as long as one runs in it, or in a folder in it', async () => {
  const world = await deskWorld();
  const { session, home, desk, laptop } = world;
  const web = join(home, 'web');
  await mkdir(join(web, 'part'), { recursive: true });
  const has = () =>
    [web, join(web, 'part'), join(home, 'we'), home].map((one) => desk.hasCommand(one));
  expect(has()).toEqual([false, false, false, false]);
  inFolder(world, join(web, 'part'));
  await ask(world, 'terminal.run', { id: 'a', session, command: 'sleep 1000' }, laptop);
  expect(has()).toEqual([true, true, false, true]);
  await ask(world, 'terminal.stop', { id: 'a' }, laptop);
  await whole(world, 'a', laptop);
  expect(has()).toEqual([false, false, false, false]);
});

test('nobody reads or stops the command of another app', async () => {
  const world = await deskWorld();
  await ask(world, 'terminal.run', { id: 'a', command: 'echo mine' });
  expect(await ask(world, 'terminal.read', { id: 'a', from: 0 }, world.laptop)).toBe('not_found');
  expect(await ask(world, 'terminal.stop', { id: 'a' }, world.laptop)).toBe('not_found');
  expect(await whole(world, 'a')).toBe('mine\n');
});

test('a command finds nothing of Flux around it', async () => {
  const world = await deskWorld();
  await ask(world, 'terminal.run', { id: 'a', command: 'echo "[$FLUX_SECRET$FORCE_COLOR]"' });
  expect(await whole(world, 'a')).toBe('[1]\n');
});

test('what was said is forgotten once nobody asks for it, and is not run again', async () => {
  const world = await deskWorld({ unread: 100 });
  const run = { id: 'a', command: 'echo x' };
  await ask(world, 'terminal.run', run);
  await whole(world, 'a');
  // Asking is what keeps it, so it is asked less often than that.
  await vi.waitFor(
    async () => {
      expect(await ask(world, 'terminal.read', { id: 'a', from: 0 })).toBe('not_found');
    },
    { interval: 200, timeout: 4000 },
  );
  expect(await ask(world, 'terminal.run', run)).toEqual({});
  expect(await ask(world, 'terminal.read', { id: 'a', from: 0 })).toBe('not_found');
});

test('a device that is removed loses its command at once, and no other does', async () => {
  const world = await deskWorld();
  const { phone, laptop, box } = world;
  await ask(world, 'terminal.run', { id: 'a', command: 'sleep 1000' });
  await ask(world, 'terminal.run', { id: 'b', command: 'sleep 1000' }, laptop);
  const waits = ask(world, 'terminal.read', { id: 'a', from: 0 });
  box.members.remove(phone);
  expect(await waits).toMatchObject({ end: { signal: 'SIGKILL' } });
  expect(await ask(world, 'terminal.run', { id: 'c', command: 'ls' }, laptop)).toBe('busy');
  // Its line may still be there for a moment.
  expect(await ask(world, 'terminal.run', { id: 'd', command: 'ls' })).toBe('not_found');
});

test('once all is closed no clock is left, also of a command before the last', async () => {
  const world = await deskWorld();
  // So that only the clocks from here on are counted.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  await ask(world, 'terminal.run', { id: 'a', command: 'true' });
  await whole(world, 'a');
  await ask(world, 'terminal.run', { id: 'b', command: 'true' });
  await whole(world, 'b');
  expect(vi.getTimerCount()).toBe(1);
  world.desk.close();
  expect(vi.getTimerCount()).toBe(0);
});
