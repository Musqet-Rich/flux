import type { SentRow } from '@flux/protocol';

import { bytesOf } from '../bytes-of.ts';
import type { CheckApp } from './check-app.ts';
import { inChangedRepo } from './in-changed-repo.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

// Gives how many bytes there are, all of this version.
const readAll = async (app: CheckApp, row: SentRow, from = 0): Promise<number> => {
  const { box, path, version } = row;
  must(box !== undefined && path !== undefined, 'it says where the file is');
  const [part] = await app.ask('files.read', { box, path, from });
  must(part !== undefined, 'there is a part of the file');
  must(part.version === version, 'it is the file that was given');
  const next = from + bytesOf(part.data).length;
  if (next === part.size) return next;
  must(next > from && next < part.size, 'a part goes on, and not past the size');
  return readAll(app, row, next);
};

const namesIn = async (app: CheckApp, box: string): Promise<string[]> =>
  (await app.ask('files.list', { box })).flatMap(({ files }) => files.map(({ name }) => name));

export const sentChecks: readonly SharedCheck[] = [
  sharedCheck(
    {
      section: '2-messages-versions, 2.4',
      name: 'what the agent gives the person comes at once, is listed, and can be fetched',
      needs: 'turns',
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await inChangedRepo(app, bench);
      await app.rest(session, 1);
      const listed = async (): Promise<SentRow[]> =>
        (await app.ask('files.sent', { session })).flatMap(({ files }) => files);
      must((await listed()).length === 0, 'at first there is nothing');
      await app.say(session, bench.give);
      await app.rest(session, 2);
      await app.say(session, bench.give);
      await app.rest(session, 3);
      const files = app.bodies('msg.file', session);
      const [first, second] = files;
      must(first !== undefined && second !== undefined, 'each comes by itself');
      must(files.length === 2 && first.id !== second.id, 'once, and is one of its own');
      const rows = await listed();
      const ids = rows.map(({ id }) => id).join();
      must(ids === [second.id, first.id].join(), 'the newest stands first in the list');
      must(first.path !== second.path, 'the second is not written over the first');
      const sizes = await Promise.all(rows.map((row) => readAll(app, row)));
      must(sizes.join() === [second.size, first.size].join(), 'each is as large as it says');
      const names = await namesIn(app, bench.box);
      must(
        [first, second].every(({ path }) => names.includes(path ?? '')),
        'both are in the shared folder',
      );
      const chat = (await app.page(session)).entries.filter(({ kind }) => kind === 'msg.file');
      must(chat.length === 2, 'they stand in the chat');
      const nobody = { session: `${bench.box}-nobody` };
      must((await app.refusal('files.sent', nobody)).code === 'not_found', 'nobody has none');
    },
  ),

  sharedCheck(
    {
      section: '2-messages-versions, 2.4',
      name: 'nothing outside the shared folder of a box can be asked for',
    },
    async ({ bench: { box }, connect }) => {
      const app = await connect();
      const code = async (method: string, params: object): Promise<string> =>
        (await app.refusal(method, params)).code;
      const ways = ['..', '../log.db', '/etc/hosts', '.', '.git', 'no such file'];
      const each = ways.flatMap((path) => [
        code('files.read', { box, path, from: 0 }),
        code('files.list', { box, path }),
      ]);
      const codes = new Set(await Promise.all(each));
      must(
        [...codes].join('') === 'not_found',
        `the code is not_found, and not ${[...codes].join()}`,
      );
      const nobody = 'nobody'.padEnd(22, '_');
      must((await code('files.list', { box: nobody })) === 'not_found', 'nobody has none');
      const both = { box, session: `${box}-one`, path: 'a', from: 0 };
      must((await code('files.read', both)) === 'bad_request', 'it is one folder or the other');
    },
  ),
];
