import type { CheckApp } from './check-app.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

const bytesOf = (data: string): Uint8Array =>
  Uint8Array.from(
    atob(data.replaceAll('-', '+').replaceAll('_', '/')),
    (one) => one.codePointAt(0) ?? 0,
  );

const whole = async (app: CheckApp, id: string, from = 0): Promise<Uint8Array[]> => {
  const parts = await app.ask('detail.get', { sort: 'text', id, from });
  const [part] = parts;
  must(part !== undefined && parts.length === 1, 'there is one part for each question');
  const piece = bytesOf(part.data);
  const next = from + piece.length;
  must(piece.length > 0 && next <= part.size, 'a part goes on, and not past the size');
  return next === part.size ? [piece] : [piece, ...(await whole(app, id, next))];
};

// What is too big for the log.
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
      const pieces = await whole(app, message.whole);
      const read = await new Blob(pieces.map((one) => new Uint8Array(one))).text();
      must(read === text, 'the parts together are the whole text');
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
];
