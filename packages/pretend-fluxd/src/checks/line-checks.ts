import type { KnownEntry } from '@flux/protocol';
import { rcFormat } from '@flux/protocol';

import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

const section = '2-messages-versions, 2.3';
const kilobyte = 1024;

const bytes = (texts: readonly string[]): number =>
  texts.reduce((sum, text) => sum + new TextEncoder().encode(text).length, 0);

// The frames themselves, whatever is in them.
export const lineChecks: readonly SharedCheck[] = [
  sharedCheck({ section, name: 'a box says hello first' }, async ({ connect }) => {
    const { frames } = await connect();
    const [first] = frames;
    must(first?.type === 'hello', 'the first frame is a hello');
    must(first.rcFormat === rcFormat, 'the hello carries the format of the candidates');
  }),

  sharedCheck(
    { section: '2-messages-versions, 3.5', name: 'an app of another format gets no answers' },
    async ({ app, connect }) => {
      const other = app();
      await other.greet({ rcFormat: rcFormat + 1 });
      other.send({ type: 'req', id: 'other', method: 'sessions.list', params: {} });
      // By the time this one has its answer, the other would have had its own.
      await (await connect()).rows();
      must(!other.frames.some(({ type }) => type === 'res'), 'it is refused, not answered');
    },
  ),

  sharedCheck(
    { section, name: 'an unknown frame, topic or field is ignored' },
    async ({ app: start }) => {
      const app = start();
      await app.greet();
      app.send({ type: 'wave', id: 'wave' });
      app.send({ type: 'live', topic: 'weather', data: { sun: true } });
      const more = { id: 'more', method: 'sessions.list', params: { glow: 1 }, glow: 1 };
      app.send({ type: 'req', ...more });
      const answer = await app.wait('an answer', () =>
        app.frames.find((one) => one.type === 'res'),
      );
      must(answer.id === 'more', 'nothing is said about a frame that nobody knows');
      must(answer.ok, 'a field that nobody knows spoils nothing');
    },
  ),

  sharedCheck({ section, name: 'an unknown method is unsupported' }, async ({ connect }) => {
    const { code } = await (await connect()).refusal('weather.get', {});
    must(code === 'unsupported', `the code is unsupported, and not ${code}`);
  }),

  sharedCheck(
    { section, name: 'a question that makes no sense stops no other' },
    async ({ connect }) => {
      const app = await connect();
      const [refusal, rows, values] = await Promise.all([
        app.refusal('session.page', { session: 7 }),
        app.rows(),
        app.ask('values.list', {}),
      ]);
      must(refusal.code === 'bad_request', 'what makes no sense is a bad request');
      must(Array.isArray(rows) && values.length > 0, 'the others are answered');
    },
  ),

  sharedCheck(
    {
      section: '2-messages-versions, 2.4',
      name: 'a large answer comes in parts of at most 256 KB',
      needs: 'turns',
    },
    async ({ connect }) => {
      const app = await connect();
      const text = 'All of this is a single line. '.repeat(5000);
      const session = await app.begin(text);
      await app.rest(session, 1);
      const parts = await app.ask('session.page', { session, seen: {} });
      must(parts.length > 1, 'more than 256 KB does not come in one part');
      for (const { entries, queue = [] } of parts) {
        must(bytes([...entries, ...queue]) <= 256 * kilobyte, 'no part is larger than 256 KB');
      }
      const whole = app.read(parts.flatMap(({ entries }) => entries));
      const said = (one: KnownEntry): boolean => one.kind === 'msg.user' && one.body.text === text;
      must(
        whole.some((one) => said(one)),
        'the parts together are the whole answer',
      );
    },
  ),
];
