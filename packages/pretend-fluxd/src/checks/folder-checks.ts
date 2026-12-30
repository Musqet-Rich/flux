import type { FolderFile } from '@flux/protocol';

import { bytesOf } from '../bytes-of.ts';
import type { CheckApp } from './check-app.ts';
import { inChangedRepo } from './in-changed-repo.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

const section = '2-messages-versions, 2.4';

const listed = async (app: CheckApp, session: string, path?: string): Promise<FolderFile[]> => {
  const parts = await app.ask('files.list', { session, path });
  return parts.flatMap(({ files }) => files);
};

// Gives how many bytes there are.
const readAll = async (
  app: CheckApp,
  asked: { session: string; path: string },
  from = 0,
  before?: string,
): Promise<number> => {
  const parts = await app.ask('files.read', { ...asked, from });
  const [part] = parts;
  must(part !== undefined && parts.length === 1, 'there is one part for each question');
  const next = from + bytesOf(part.data).length;
  must(
    before === undefined || part.version === before,
    'a file that nobody changes stays the same',
  );
  if (next === part.size) return next;
  must(next > from && next < part.size, 'a part goes on, and not past the size');
  return readAll(app, asked, next, part.version);
};

const inOrder = (files: readonly FolderFile[]): string =>
  files
    .toSorted((a, b) => Number(b.type === 'folder') - Number(a.type === 'folder'))
    .map(({ name }) => name)
    .join('\n');

export const folderChecks: readonly SharedCheck[] = [
  sharedCheck(
    { section, name: 'what is in the folder of a session is listed, and each file can be read' },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await inChangedRepo(app, bench);
      const files = await listed(app, session);
      const of = (type: FolderFile['type']): FolderFile[] =>
        files.filter((one) => one.type === type);
      const names = files.map(({ name }) => name);
      must(new Set(names).size === names.length, 'each is there once');
      must(names.join('\n') === inOrder(files), 'folders come first');
      must(
        !names.includes('.git') && !names.includes('node_modules'),
        'and not what git keeps out',
      );
      must(of('link').length > 0, 'a link is shown as one');
      const [folder] = of('folder');
      must(folder !== undefined, 'there is a folder in it');
      const inner = await listed(app, session, folder.name);
      const paths = inner.map(({ name, type, size }) => ({
        path: `${folder.name}/${name}`,
        type,
        size,
      }));
      const outer = files.map(({ name, type, size }) => ({ path: name, type, size }));
      const all = [...outer, ...paths].filter(({ type }) => type === 'file');
      must(paths.length > 0 && all.length > 0, 'there is something in both');
      const sizes = await Promise.all(all.map(async ({ path }) => readAll(app, { session, path })));
      must(
        all.every(({ size }, at) => size === sizes[at]),
        'each is as large as the list says',
      );
    },
  ),

  sharedCheck(
    { section, name: 'nothing outside the folder of a session can be asked for' },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await inChangedRepo(app, bench);
      const code = async (method: string, params: object): Promise<string> =>
        (await app.refusal(method, params)).code;
      const files = await listed(app, session);
      const link = files.find(({ type }) => type === 'link')?.name ?? '';
      const ways = ['..', '../outside', '/etc/hosts', '.', '.git', '.git/config', 'no such file'];
      const each = [...ways, link, `${link}/config`].flatMap((path) => [
        code('files.read', { session, path, from: 0 }),
        code('files.list', { session, path }),
      ]);
      // What git ignores.
      each.push(code('files.read', { session, path: 'node_modules/a.js', from: 0 }));
      const codes = new Set(await Promise.all(each));
      must(
        [...codes].join('') === 'not_found',
        `the code is not_found, and not ${[...codes].join()}`,
      );
      const folder = files.find(({ type }) => type === 'folder')?.name ?? '';
      const file = files.find(({ type }) => type === 'file')?.name ?? '';
      const asFile = await code('files.read', { session, path: folder, from: 0 });
      must(asFile === 'not_found', 'a folder is no file');
      const asFolder = await code('files.list', { session, path: file });
      must(asFolder === 'not_found', 'and a file no folder');
      const nobody = `${bench.box}-nobody`;
      must((await code('files.list', { session: nobody })) === 'not_found', 'nobody has none');
      // One in no repo has its files all the same.
      await listed(app, await app.begin('Hello'));
    },
  ),
];
