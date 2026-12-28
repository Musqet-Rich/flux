import type { KnownEntry } from '@flux/protocol';
import { topics } from '@flux/protocol';

import type { CheckApp } from './check-app.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

const section = '1-log, 3.3';
const needs = 'turns';

const idsOf = (entries: readonly KnownEntry[] | undefined): string =>
  (entries ?? []).flatMap((one) => (one.kind === 'queue' ? [one.body.id] : [])).join();

// Waits until the newest order of the queue is this one.
const order = async (app: CheckApp, session: string, ids: readonly string[]): Promise<void> => {
  await app.wait(`the order ${ids.join()}`, () => {
    const last = app.live('queue').findLast((one) => one.session === session);
    return last?.ids.join() === ids.join() ? true : undefined;
  });
};

// Whether each message has come as an entry by the time that the order of the queue names it.
const isTextFirst = (app: CheckApp): boolean => {
  const known = new Set<string>();
  return app.frames.every((frame) => {
    if (frame.type !== 'live') return true;
    const { topic, data } = frame;
    if (topic === 'entries' && topics.understands(topic, data)) {
      for (const one of app.read(data.entries)) if (one.kind === 'queue') known.add(one.body.id);
    }
    return topic !== 'queue' || !topics.understands(topic, data)
      ? true
      : data.ids.every((id) => known.has(id));
  });
};

// What a box works out and sends by itself, so that no app has to.
export const liveChecks: readonly SharedCheck[] = [
  sharedCheck(
    { section, name: 'a changed row of the list goes whole to every app' },
    async ({ connect }) => {
      const app = await connect();
      const other = await connect();
      const session = await app.begin('Hello');
      const body = { name: 'title', value: 'Another' };
      await app.ask('value.set', { kind: 'session.mark', session, stamp: null, body });
      const row = await other.wait('the new row, live', () =>
        other.live('session').findLast((one) => one.session === session && one.title === 'Another'),
      );
      must(row.agent !== '' && row.state !== undefined, 'the rest of the row is there too');
      const stamp = row.stamps?.title;
      must(stamp !== undefined, 'it has the stamp of the title in force');
      const next = { ...body, value: 'One more' };
      await other.ask('value.set', { kind: 'session.mark', session, stamp, body: next });
      must((await app.row(session)).title === 'One more', 'with that stamp it can be changed');
    },
  ),

  sharedCheck(
    { section, name: 'the queue is beside the end of a session, in the order it will run', needs },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await app.begin(bench.long);
      const turn = await app.running(session);
      must((await app.page(session)).queue?.length === 0, 'it is there when empty too');
      const one = await app.say(session, 'One');
      const two = await app.say(session, 'Two');
      const { queue, entries, seen } = await app.page(session);
      must(idsOf(queue) === `${one},${two}`, 'all that waits is in it, in order');
      const last = entries.at(-1);
      must(last !== undefined, 'a page has entries');
      const before = { log: last.log, seq: last.seq };
      const older = await app.page(session, { seen, before });
      must(older.queue === undefined, 'a page before another has none');
      await app.done(session, 'session.stop', { turn });
      await app.rest(session, 1);
      const held = await app.page(session);
      must(idsOf(held.queue) === `${one},${two}`, 'what is held is in it as well');
      must((await app.row(session)).queued === 2, 'and the row counts it');
    },
  ),

  sharedCheck(
    { section, name: 'the order of the queue goes to who has the session open', needs },
    async ({ bench, connect }) => {
      const app = await connect();
      const other = await connect();
      const session = await app.begin(bench.long);
      await app.running(session);
      await app.page(session);
      const one = await app.say(session, 'One');
      await order(app, session, [one]);
      const two = await app.say(session, 'Two');
      await order(app, session, [one, two]);
      await app.done(session, 'queue.remove', { message: one });
      await order(app, session, [two]);
      await app.done(session, 'queue.now', { message: two });
      await order(app, session, []);
      must(isTextFirst(app), 'each text comes as an entry before the order names it');
      await other.rows();
      must(other.live('queue').length === 0, 'an app that has not opened it is not told');
    },
  ),

  sharedCheck(
    {
      section: '2-messages-versions, 2.3',
      name: 'a page of what is older does not open the session',
      needs,
    },
    async ({ connect }) => {
      const app = await connect();
      const other = await connect();
      const session = await app.begin('Hello');
      await app.rest(session, 1);
      await app.page(session);
      await other.rest(session, 1);
      const last = other.entries(session).at(-1);
      must(last !== undefined, 'what is written goes to every app');
      await other.page(session, { before: { log: last.log, seq: last.seq } });
      await app.say(session, 'Hello again');
      await app.rest(session, 2);
      must(app.live('stream').length > 0, 'text is streamed to who has opened it');
      await other.rows();
      must(other.live('stream').length === 0, 'none to who has only looked back');
      must(other.live('queue').length === 0, 'nor the order of the queue');
    },
  ),

  sharedCheck(
    { section, name: 'an app that has left a session is not told what is written there', needs },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('Hello');
      await app.rest(session, 1);
      await app.page(session);
      await app.ask('session.leave', { session });
      const before = app.live('stream').length;
      await app.say(session, 'Hello again');
      await app.rest(session, 2);
      must(app.live('stream').length === before, 'no text is streamed to it');
      must(app.live('queue').length === 0, 'nor the order of the queue');
    },
  ),
];
