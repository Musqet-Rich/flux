// @full-writes
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { atTerminal } from '../test/at-terminal.ts';
import { person } from '../test/people.ts';
import { callBox } from '../test/real-relay.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { wholeBox } from '../test/whole-box.ts';
import { logs } from './log/test/logs.ts';
import { openBox } from './open-box.ts';
import { startBox } from './start-box.ts';

test('closing it ends an open pairing at once, and lets another have the folder', async () => {
  const { start, said } = await wholeBox();
  const box = await start();
  const pair = atTerminal(box.folder, 'pair');
  await pair.until('Ctrl-C ends it.');
  await box.close();
  expect(await pair.code).toBe(1);
  // Twice is as good as once.
  await box.close();
  const next = await start();
  expect(await atTerminal(next.folder, 'members').code).toBe(0);
  expect(said).toEqual([]);
});

test('it asks for what the disk has damaged, and gives it up if nobody else can have it', async () => {
  const { start, folder } = await wholeBox();
  await (await start()).close();
  logs.edit(folder, "UPDATE entries SET text = '{' WHERE seq = 1");
  // Working everything out again finds it, as after an update of fluxd.
  logs.edit(folder, 'UPDATE d_made_by SET version = 0');
  await (await start()).close();
  const box = await openBox(folder);
  const { damaged, lost } = box.log.store.odd();
  box.close();
  expect(damaged).toBe(0);
  expect(lost).toBeGreaterThan(0);
});

const quiet = { warn: (): void => {}, fault: (): void => {} };

test('a wrong FLUXD_RELAY stops the start and leaves the folder free', async () => {
  const home = await tempFolder();
  const env = { FLUXD_RELAY: 'relay.example.com' };
  await expect(startBox({ env, home, ...quiet })).rejects.toThrow('no address of a relay');
  (await openBox(join(home, '.fluxd'))).close();
});

test('if the last thing cannot start, all before it is ended again', async () => {
  const home = await tempFolder();
  // Too long for the socket of the terminal, which comes after everything else.
  const folder = join(home, 'a'.repeat(100));
  const env = { FLUXD_RELAY: 'http://127.0.0.1:9', FLUXD_DATA: folder };
  const said: string[] = [];
  const warn = (sentence: string): void => {
    said.push(sentence);
  };
  await expect(startBox({ env, home, ...quiet, warn })).rejects.toThrow('too long');
  const box = await openBox(folder);
  // It had begun with its log.
  expect(box.log.store.values('box.info')).toHaveLength(1);
  box.close();
  // It has let go of the relay at once, and says nothing of it.
  expect(said).toEqual([]);
});

test('members are told what the computer is called, before anything else', async () => {
  const { start, folder } = await wholeBox();
  await (await start({ name: () => Promise.resolve('Harbour') })).close();
  const box = await openBox(folder);
  const [info] = box.log.store.values('box.info');
  box.close();
  expect(info?.body).toMatchObject({ name: 'Harbour' });
});

test('shows one member by its id', async () => {
  const { start } = await wholeBox();
  const box = await start();
  const all = atTerminal(box.folder, 'members');
  await all.code;
  const id = all.screen().trimEnd().slice(-22);
  const one = atTerminal(box.folder, 'members', id);
  expect(await one.code).toBe(0);
  expect(all.screen()).not.toContain('Added through:');
  expect(one.screen()).toContain('Added through:');
  await box.close();
});

test('who is connected hears at once of what is changed at the terminal', async () => {
  const { start, folder, relay, app, box } = await wholeBox();
  const lost = await person();
  const before = await openBox(folder);
  await before.members.add({ key: lost.key, type: 'app' });
  before.close();
  const running = await start();
  const caller = await callBox(relay, app, box);
  await caller.greet();
  const heard = (async (): Promise<unknown> => {
    let message = await caller.read();
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    while (message['type'] !== 'members') message = await caller.read();
    return message;
  })();
  const at = atTerminal(running.folder, 'members', 'remove', lost.id);
  await at.answer('if it is not: ', '');
  await at.answer('if it is right: ', '');
  await at.answer('(yes/no)', 'yes');
  expect(await at.code).toBe(0);
  expect(JSON.stringify(await heard)).toContain(lost.id);
});
