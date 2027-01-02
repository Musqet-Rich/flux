import type { ToolDetail } from '@flux/protocol';
import { toolDetails } from '@flux/protocol';

import { bytesOf } from '../bytes-of.ts';
import { changeChecks } from './change-checks.ts';
import type { CheckApp } from './check-app.ts';
import { folderChecks } from './folder-checks.ts';
import { must } from './must.ts';
import { sentChecks } from './sent-checks.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

type Sort = 'text' | 'tools';

const pieces = async (app: CheckApp, sort: Sort, id: string, from = 0): Promise<Uint8Array[]> => {
  const parts = await app.ask('detail.get', { sort, id, from });
  const [part] = parts;
  must(part !== undefined && parts.length === 1, 'there is one part for each question');
  const piece = bytesOf(part.data);
  const next = from + piece.length;
  must(piece.length > 0 && next <= part.size, 'a part goes on, and not past the size');
  return next === part.size ? [piece] : [piece, ...(await pieces(app, sort, id, next))];
};

const whole = async (app: CheckApp, sort: Sort, id: string): Promise<string> =>
  new Blob((await pieces(app, sort, id)).map((one) => new Uint8Array(one))).text();

const toolsOf = async (app: CheckApp, turn: string): Promise<ToolDetail[]> => {
  const reading = toolDetails.read(await whole(app, 'tools', turn));
  must(reading.ok, 'the tools of a turn can be read');
  return reading.value;
};

// What is too big for the log, or not worth its room.
export const detailChecks: readonly SharedCheck[] = [
  sharedCheck(
    {
      section: '1-log, 2.2',
      name: 'a text too long for the log is cut there, and can be fetched whole',
      needs: 'turns',
    },
    async ({ connect }) => {
      const app = await connect();
      const text = 'All of this is a single line. '.repeat(10_000);
      const session = await app.begin(text);
      const message = await app.wait('the message', () => app.bodies('msg.user', session)[0]);
      must(message.text !== '' && text.startsWith(message.text), 'the start of it is in the log');
      must(typeof message.whole === 'string', 'it says where the whole of it is');
      must(
        (await whole(app, 'text', message.whole)) === text,
        'the parts together are the whole text',
      );
    },
  ),

  sharedCheck(
    {
      section: '1-log, 2.1',
      name: 'the tools of a turn can be fetched later, and what went in and came out of each',
      needs: 'turns',
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await app.begin(bench.long);
      const turn = await app.running(session);
      await app.page(session);
      const over = await app.wait('the end of a tool', () =>
        app.live('tool').find(({ state }) => state === 'done'),
      );
      const now = (await toolsOf(app, turn)).find(({ id }) => id === over.id);
      must(now?.state === 'done' && now.name === over.name, 'one that is over is in the list');
      const did = await whole(app, 'text', over.id);
      must(did !== '', 'it says what the tool did');
      const [piece] = await app.ask('detail.get', { sort: 'text', id: over.id, from: 0 });
      const given = piece?.given;
      must(given !== undefined, 'it says how much of that went in');
      const rest = (piece?.size ?? 0) - given;
      must(given === 0 || rest === 0 || rest > 2, 'an empty line stands before what came out');
      const asked = { sort: 'text', id: over.id, from: 0 } as const;
      const [same] = await app.ask('detail.get', { ...asked, turn });
      must(same?.data === piece?.data, 'it is found by its turn too');
      const { code } = await app.refusal('detail.get', { ...asked, turn: crypto.randomUUID() });
      must(code === 'not_found', `a call of another turn is not found, and not ${code}`);
      await app.command(session, 'session.stop', { turn });
      await app.rest(session, 1);
      const later = await toolsOf(app, turn);
      const [ended] = app.bodies('turn.ended', session);
      must(later.length === ended?.tools, 'there are as many as the end of the turn says');
      must(!later.some(({ state }) => state === 'running'), 'none is left running');
    },
  ),

  sharedCheck(
    {
      section: '2-messages-versions, 2.4',
      name: 'a detail that is not there is not found',
    },
    async ({ connect }) => {
      const params = { sort: 'text', id: crypto.randomUUID(), from: 0 };
      const { code } = await (await connect()).refusal('detail.get', params);
      must(code === 'not_found', `the code is not_found, and not ${code}`);
    },
  ),

  ...changeChecks,
  ...folderChecks,
  ...sentChecks,
];
