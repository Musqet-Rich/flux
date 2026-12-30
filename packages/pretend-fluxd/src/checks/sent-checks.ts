import { bytesOf } from '../bytes-of.ts';
import type { CheckApp } from './check-app.ts';
import { inChangedRepo } from './in-changed-repo.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

// Gives how many bytes there are.
const readAll = async (app: CheckApp, id: string, from = 0): Promise<number> => {
  const [part] = await app.ask('detail.get', { sort: 'attachment', id, from });
  must(part !== undefined, 'there is a part of the file');
  const next = from + bytesOf(part.data).length;
  if (next === part.size) return next;
  must(next > from && next < part.size, 'a part goes on, and not past the size');
  return readAll(app, id, next);
};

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
      const listed = async (): Promise<string[]> =>
        (await app.ask('files.sent', { session })).flatMap(({ files }) =>
          files.map(({ id }) => id),
        );
      must((await listed()).length === 0, 'at first there is nothing');
      await app.say(session, bench.give);
      await app.rest(session, 2);
      await app.say(session, bench.give);
      await app.rest(session, 3);
      const files = app.bodies('msg.file', session);
      const [first, second] = files;
      must(first !== undefined && second !== undefined, 'each comes by itself');
      must(files.length === 2 && first.id !== second.id, 'once, and is one of its own');
      const ids = await listed();
      must(ids.join() === [second.id, first.id].join(), 'the newest stands first in the list');
      must((await readAll(app, first.id)) === first.size, 'it is as large as it says');
      const chat = (await app.page(session)).entries.filter(({ kind }) => kind === 'msg.file');
      must(chat.length === 2, 'they stand in the chat');
      const nobody = { session: `${bench.box}-nobody` };
      must((await app.refusal('files.sent', nobody)).code === 'not_found', 'nobody has none');
    },
  ),
];
