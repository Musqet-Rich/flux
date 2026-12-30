// @full-writes
import { expect, test } from 'vitest';

import { fullDisk } from '../../test/full-disk.ts';
import { noRepos } from '../../test/no-repos.ts';
import { report, sendWorld as world } from '../../test/send-world.ts';
import type { GivenFile } from '../files/copy-in.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import { RepoError } from '../repos/repo-error.ts';

test('the chat says where in the shared folder the file is, and has nothing of the file itself', async () => {
  const { box, taken, send, sent, turn } = await world();
  const answer = await send({ path: 'out/report.md', note: ' What I found \nand more' });
  expect(answer).toMatchObject({ failed: false });
  // The agent may want to say it in its own words.
  expect(answer?.text).toContain('"report 2.md"');
  const { name, path, size, version } = report;
  const file = { name, path, size, version, note: 'What I found', turn: turn() };
  expect(sent()).toEqual([{ ...file, id: expect.any(String) as unknown }]);
  expect(taken).toEqual([[box.folder, 'out/report.md']]);
});

test('the agent is told where the shared folder is', async () => {
  const { tools } = await world();
  const tool = tools().find(({ name }) => name === 'flux_send_file');
  expect(tool?.about).toContain(noRepos.files.shared.folder);
});

test('the same file twice is two files, also from an agent that the agent has started', async () => {
  const { send, sent } = await world();
  await send({ path: 'a', note: null });
  await send({ path: 'a' }, true);
  const ids = sent().map(({ id }) => id);
  expect(new Set(ids).size).toBe(2);
  expect(sent()).toMatchObject([{ note: null }, { note: null }]);
});

test.each([
  ['no path', {}, 'The path could not be read'],
  ['an empty path', { path: ' ' }, 'The path could not be read'],
  ['a list of paths', { path: ['hunter2'] }, 'The path could not be read'],
  ['a note that is no text', { path: 'a', note: 7 }, 'The note could not be read'],
])('it refuses %s', async (_, input, words) => {
  const { send, sent, taken } = await world();
  expect(await send(input)).toMatchObject({
    failed: true,
    text: expect.stringContaining(words) as unknown,
  });
  expect([sent(), taken]).toEqual([[], []]);
});

test('the agent hears why a file cannot be had, and nothing is sent', async () => {
  const { send, sent, box } = await world({}, () =>
    Promise.reject(new RepoError('This is a folder.')),
  );
  expect(await send({ path: 'a' })).toEqual({
    failed: true,
    text: 'Nothing was sent. This is a folder.',
  });
  expect([sent(), box.troubles]).toEqual([[], []]);
});

test('a name or a note that would spoil the line it stands in is made plain', async () => {
  const name = 'a\n\u{202E}b.txt';
  const { send, sent } = await world({}, () => Promise.resolve({ ...report, name, path: name }));
  await send({ path: 'a', note: '\u{202E}What\tI \u{7}found\u{0}' });
  const shown = { name: 'a\u{FFFD}\u{FFFD}b.txt', note: 'What I  found' };
  // It is asked for by what it is really called.
  expect(sent()).toMatchObject([{ ...shown, path: name }]);
});

test.each([
  ['the entry', { isFull: true, given: (): Promise<GivenFile> => Promise.resolve(report) }],
  ['the copy', { isFull: false, given: () => Promise.reject(new DiskFullError('made up')) }],
])('if the disk is too full for %s the agent hears it, and no copy stays', async (_, step) => {
  const disk = fullDisk((kinds) => kinds.includes('msg.file'));
  disk.full = step.isFull;
  let undone = 0;
  const undo = (): Promise<void> => {
    undone += 1;
    return Promise.resolve();
  };
  const { send, sent } = await world({ around: disk.around }, async () => ({
    ...(await step.given()),
    undo,
  }));
  expect(await send({ path: 'a' })).toMatchObject({
    failed: true,
    text: expect.stringContaining('The disk of this box is full') as unknown,
  });
  expect(sent()).toEqual([]);
  expect(undone).toBe(Number(step.isFull));
});

test('one that is there when the turn is over is not sent, and no copy stays', async () => {
  const copying = Promise.withResolvers<GivenFile>();
  const undone = Promise.withResolvers<void>();
  const undo = (): Promise<void> => {
    undone.resolve();
    return undone.promise;
  };
  const { box, session, send, sent, stop } = await world({}, () => copying.promise);
  const answer = send({ path: 'a' });
  stop();
  await box.until(() => box.bodies('turn.ended', session).length > 0);
  copying.resolve({ ...report, undo });
  expect(await answer).toMatchObject({ failed: true, text: 'Not now: your turn is being ended.' });
  await undone.promise;
  expect(sent()).toEqual([]);
});

test('a copy is wanted for as long as the turn that asked for it runs', async () => {
  const asked = Promise.withResolvers<() => boolean>();
  const { box, session, send, stop } = await world({}, (_folder, _path, isWanted = () => false) => {
    asked.resolve(isWanted);
    return Promise.resolve(report);
  });
  await send({ path: 'a' });
  const isWanted = await asked.promise;
  expect(isWanted()).toBe(true);
  stop();
  await box.until(() => box.bodies('turn.ended', session).length > 0);
  expect(isWanted()).toBe(false);
});
