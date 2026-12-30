import type { SessionState } from '@flux/protocol';
import { setImmediate as round } from 'node:timers/promises';
import { expect, test } from 'vitest';

import type { AnswersWorld } from '../../test/answers-world.ts';
import { answersWorld } from '../../test/answers-world.ts';
import { person } from '../../test/people.ts';
import { noRepos } from '../../test/no-repos.ts';
import type { Files } from '../files/open-files.ts';
import { RepoError } from '../repos/repo-error.ts';

// A session in this folder, and what an app gets that asks about it.
const world = async (
  files: Partial<Files>,
  folder: string | null = '/work/one',
): Promise<
  Pick<AnswersWorld, 'append' | 'setTime'> & {
    // This one, and another full member.
    box: string;
    other: string;
    session: string;
    warnings: string[];
    asked: (method: string, params: object) => Promise<object[]>;
  }
> => {
  const given = { files: { ...noRepos.files, ...files } };
  const { box, greeted, append, setTime, session, warnings } = await answersWorld(given);
  const other = await person();
  await box.members.add({ key: other.key, type: 'full', name: undefined });
  const body: SessionState = { run: 'finished', doing: 'none', folder };
  append({ kind: 'session.state', session, term: 1, body });
  const app = greeted();
  return {
    append,
    setTime,
    box: box.id,
    other: other.id,
    session,
    warnings,
    asked: async (method, params) => {
      const id = app.request(method, params);
      await round();
      return app.frames.filter((one) => one.type === 'res' && one.id === id);
    },
  };
};

test('an app gets what is in the folder of a session, in one inside it, and a part of a file', async () => {
  const seen: unknown[] = [];
  const row = { name: 'a.txt', type: 'file', size: 3 } as const;
  const part = { data: 'YWJj', size: 3, version: 'one' };
  const { session, asked } = await world({
    list: (...params) => {
      seen.push(params);
      return Promise.resolve({ files: [row], isCut: seen.length === 1 });
    },
    read: (...params) => {
      seen.push(params);
      return Promise.resolve(part);
    },
  });
  const [cut] = await asked('files.list', { session });
  expect(cut).toMatchObject({ ok: true, more: false, result: { files: [row], cut: true } });
  const [all] = await asked('files.list', { session, path: 'src' });
  expect(all).toHaveProperty('result', { files: [row] });
  const [one] = await asked('files.read', { session, path: 'src/a.txt', from: 0 });
  expect(one).toMatchObject({ ok: true, more: false, result: part });
  expect(seen).toEqual([
    ['/work/one', undefined],
    ['/work/one', 'src'],
    ['/work/one', { path: 'src/a.txt', from: 0 }],
  ]);
});

test('a long list comes in parts, each of which says that there are more', async () => {
  const files = Array.from({ length: 2000 }, (_, at) => ({
    name: `${'long'.repeat(50)}${String(at)}`,
    type: 'file' as const,
    size: at,
  }));
  const { session, asked } = await world({ list: () => Promise.resolve({ files, isCut: true }) });
  const [first] = await asked('files.list', { session });
  expect(first).toMatchObject({ ok: true, more: true, result: { cut: true } });
});

const refused = (code: string): object[] => [{ ok: false, error: { code } }];

test('it says why there is nothing to show, and nothing of what went wrong is told', async () => {
  const { session, asked, warnings } = await world({
    list: () => Promise.reject(new RepoError('It took too long.', 'too_slow')),
    read: () => Promise.reject(new Error('hunter2')),
  });
  expect(await asked('files.list', { session })).toMatchObject([
    { ok: false, error: { code: 'too_slow', text: 'It took too long.' } },
  ]);
  const wrong = await asked('files.read', { session, path: 'a', from: 0 });
  expect(wrong).toMatchObject(refused('failed'));
  expect(JSON.stringify([wrong, warnings])).not.toContain('hunter2');
});

test('a session without a folder yet, or that is not there, has no files', async () => {
  const { session, asked } = await world({}, null);
  const file = { path: 'a', from: 0 };
  expect(await asked('files.list', { session })).toMatchObject(refused('no_folder'));
  expect(await asked('files.read', { session, ...file })).toMatchObject(refused('no_folder'));
  const other = `${session}-other`;
  expect(await asked('files.list', { session: other })).toMatchObject(refused('not_found'));
  expect(await asked('files.read', { session: other, ...file })).toMatchObject(
    refused('not_found'),
  );
});

test('the folder that the sessions of the box share is asked for by the box', async () => {
  const seen: unknown[] = [];
  const part = { data: 'YWJj', size: 3, version: 'one' };
  const { box, other, asked } = await world({
    shared: {
      folder: '/data/files',
      list: (...params) => {
        seen.push(params);
        return Promise.resolve({ files: [], isCut: false });
      },
      read: (...params) => {
        seen.push(params);
        return Promise.resolve(part);
      },
    },
  });
  expect(await asked('files.list', { box })).toMatchObject([{ result: { files: [] } }]);
  await asked('files.list', { box, path: 'july' });
  const file = { path: 'july/a.txt', from: 3 };
  expect(await asked('files.read', { box, ...file })).toMatchObject([{ ok: true, result: part }]);
  expect(seen).toEqual([[undefined], ['july'], [file]]);
  // Its folder is on its own disk.
  expect(await asked('files.read', { box: other, ...file })).toMatchObject(refused('away'));
  const nobody = 'x'.repeat(22);
  expect(await asked('files.list', { box: nobody })).toMatchObject(refused('not_found'));
});

test('an app gets what the agent gave the person, the newest first', async () => {
  const { append, box, session, asked, setTime } = await world({});
  expect(await asked('files.sent', { session })).toMatchObject([{ result: { files: [] } }]);
  const at = { kind: 'msg.file', session, term: 1 } as const;
  append({ ...at, body: { id: 'f1', turn: 't1', name: 'a.md', size: 3, note: 'First' } });
  setTime(2_000_000);
  const place = { path: 'july/b.png', version: 'one' };
  append({ ...at, body: { id: 'f2', turn: 't1', name: 'b.png', size: 0, note: null, ...place } });
  const files = [
    { id: 'f2', name: 'b.png', size: 0, time: 2_000_000, box, ...place },
    // From before there was a shared folder, so nobody has it.
    { id: 'f1', name: 'a.md', size: 3, note: 'First', time: 1_000_000 },
  ];
  expect((await asked('files.sent', { session }))[0]).toHaveProperty('result', { files });
  const other = `${session}-other`;
  expect(await asked('files.sent', { session: other })).toMatchObject(refused('not_found'));
});
