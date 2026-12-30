import type { Attachment } from '@flux/protocol';
import { attachmentLimits } from '@flux/protocol';

import { bytesOf } from '../bytes-of.ts';
import type { CheckApp } from './check-app.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

const file = (text: string): Attachment => ({
  id: crypto.randomUUID(),
  name: 'made up.txt',
  size: text.length,
});

// Sends what stands in the text from here to there, all of it letters of one byte, and gives back
// how much the box has then.
const put = async (
  app: CheckApp,
  { id, size }: Attachment,
  text: string,
  from: number,
  to: number,
): Promise<number> => {
  const data = btoa(text.slice(from, to)).replaceAll('+', '-').replaceAll('/', '_');
  const params = { id, size, from, data: data.replace(/=+$/u, '') };
  const [answer] = await app.ask('attachment.put', params);
  must(answer !== undefined, 'a part is answered');
  return answer.has;
};

const textOf = async (app: CheckApp, id: string, from = 0): Promise<string> => {
  const [part] = await app.ask('detail.get', { sort: 'attachment', id, from });
  must(part !== undefined, 'there is a part of the file');
  const text = new TextDecoder().decode(bytesOf(part.data));
  const next = from + text.length;
  must(text.length > 0 && next <= part.size, 'a part goes on, and not past the size');
  return next === part.size ? text : text + (await textOf(app, id, next));
};

export const fileChecks: readonly SharedCheck[] = [
  sharedCheck(
    {
      section: '2-messages-versions, 2.4',
      name: 'a file is sent in parts, also after a break, and can be fetched once it is whole',
    },
    async ({ connect }) => {
      const app = await connect();
      const text = 'Some letters. '.repeat(20_000);
      const one = file(text);
      const { part } = attachmentLimits;
      must((await put(app, one, text, 0, 0)) === 0, 'at first there is nothing of it');
      must((await put(app, one, text, 0, part)) === part, 'the box says how much it has');
      must((await put(app, one, text, 0, 100)) === part, 'a part that comes again does no harm');
      const asked = { sort: 'attachment', id: one.id, from: 0 };
      const { code } = await app.refusal('detail.get', asked);
      must(code === 'not_found', 'one that is not whole is not found');
      app.close();
      const later = await connect();
      must((await put(later, one, text, 0, 0)) === part, 'after a break the box has what it had');
      must((await put(later, one, text, part, text.length)) === text.length, 'then it has all');
      must((await textOf(later, one.id)) === text, 'what is fetched is what was sent');
    },
  ),

  sharedCheck(
    {
      section: '4-session-life, 3.2',
      name: 'a message waits until its files are here, and what came after it waits too',
      needs: 'turns',
    },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('One');
      await app.rest(session, 1);
      const one = file('abcdef');
      await put(app, one, 'abcdef', 0, 3);
      const message = { text: 'With a file', attachments: [one] };
      await app.done(session, 'session.send', { message, mode: 'queue' });
      await app.say(session, 'Later');
      must((await app.row(session)).queued === 2, 'both wait');
      await put(app, one, 'abcdef', 3, 6);
      await app.rest(session, 3);
      const given = app.bodies('msg.user', session);
      const texts = given.map(({ text }) => text).join();
      must(texts === 'One,With a file,Later', 'each is given once, in order');
      must(given[1]?.attachments?.[0]?.id === one.id, 'the message says which file it has');
    },
  ),
];
