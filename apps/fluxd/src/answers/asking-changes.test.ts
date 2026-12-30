import type { SessionState } from '@flux/protocol';
import { setImmediate as round } from 'node:timers/promises';
import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import type { HandApp } from '../../test/hand-app.ts';
import type { Repos } from '../repos/open-repos.ts';
import { RepoError } from '../repos/repo-error.ts';

const file = { path: 'a.txt', kind: 'changed', added: 1, removed: 0 } as const;
const piece = { before: 1, after: 1, lines: ['+a'] };

// A session in this folder, and an app that asks about it.
const world = async (
  repos: Partial<Repos>,
  folder: string | null = '/work/one',
): Promise<{
  session: string;
  warnings: string[];
  asked: (method: string, params: object) => Promise<ReturnType<HandApp['frames']['slice']>>;
}> => {
  const { greeted, append, session, warnings } = await answersWorld(repos);
  const body: SessionState = { run: 'finished', doing: 'none', folder };
  append({ kind: 'session.state', session, term: 1, body });
  const app = greeted();
  return {
    session,
    warnings,
    asked: async (method, params) => {
      const id = app.request(method, params);
      await round();
      return app.frames.filter((one) => one.type === 'res' && one.id === id);
    },
  };
};

test('an app gets what has changed in the folder of a session, and the lines of one file', async () => {
  const seen: unknown[] = [];
  const { session, asked } = await world({
    changes: (folder) => {
      seen.push(folder);
      return Promise.resolve({
        since: 'origin/main',
        files: [file],
        isCut: true,
        isFiltered: true,
      });
    },
    change: (folder, { path, was }) => {
      seen.push([folder, path, was]);
      return Promise.resolve({ file, pieces: [piece], isCut: false });
    },
  });
  expect(await asked('diff.list', { session })).toMatchObject([
    {
      ok: true,
      result: { since: 'origin/main', files: [file], cut: true, filtered: true },
      more: false,
    },
  ]);
  const wanted = { session, path: 'a.txt', was: 'b.txt' };
  const [answer] = await asked('diff.file', wanted);
  expect(answer).toMatchObject({ ok: true, more: false });
  expect(answer).toHaveProperty('result', { file, pieces: [piece] });
  expect(seen).toEqual(['/work/one', ['/work/one', 'a.txt', 'b.txt']]);
});

test('a long list and a long file come in parts, each with what is true of all', async () => {
  const files = Array.from({ length: 2000 }, (_, at) => ({
    ...file,
    path: `${'long/'.repeat(40)}${String(at)}`,
  }));
  const pieces = Array.from({ length: 10 }, () => ({
    ...piece,
    lines: [`+${'a'.repeat(60_000)}`],
  }));
  const { session, asked } = await world({
    changes: () => Promise.resolve({ since: 'main', files, isCut: false, isFiltered: false }),
    change: () => Promise.resolve({ file, pieces, isCut: true }),
  });
  const [list] = await asked('diff.list', { session });
  expect(list).toMatchObject({ more: true, result: { since: 'main' } });
  expect(list).not.toHaveProperty('result.filtered');
  const [lines] = await asked('diff.file', { session, path: 'a.txt' });
  expect(lines).toMatchObject({ more: true, result: { file, cut: true } });
});

test('it says why there is nothing to show, and nothing of what went wrong is told', async () => {
  const { session, asked, warnings } = await world({
    changes: () => Promise.reject(new RepoError('It took too long.', 'too_slow')),
    change: () => Promise.reject(new Error('hunter2')),
  });
  expect(await asked('diff.list', { session })).toMatchObject([
    { ok: false, error: { code: 'too_slow', text: 'It took too long.' } },
  ]);
  expect(warnings).toEqual([]);
  const wrong = await asked('diff.file', { session, path: 'a.txt' });
  expect(wrong).toMatchObject([{ ok: false, error: { code: 'failed' } }]);
  expect(JSON.stringify([wrong, warnings])).not.toContain('hunter2');
});

const refused = (code: string): object[] => [{ ok: false, error: { code } }];

test('a session without a folder yet, or that is not there, has none', async () => {
  const { session, asked } = await world({}, null);
  expect(await asked('diff.list', { session })).toMatchObject(refused('no_folder'));
  const path = 'a.txt';
  expect(await asked('diff.file', { session, path })).toMatchObject(refused('no_folder'));
  const other = `${session}-other`;
  expect(await asked('diff.list', { session: other })).toMatchObject(refused('not_found'));
  expect(await asked('diff.file', { session: other, path })).toMatchObject(refused('not_found'));
});
