import type { KnownEntry } from '@flux/protocol';
import { entryKinds } from '@flux/protocol';

import type { CheckApp, ReadPage } from './check-app.ts';
import { CheckFailed } from './check-failed.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

const section = '1-log, 3.3';
const pageSize = 50;

const keys = (entries: readonly KnownEntry[]): string[] =>
  entries.map(({ log, seq }) => `${log} ${String(seq)}`);

// Without the versions of a value that were replaced: the chat shows none of them, so a page need not
// have them, and they come live all the same.
const lasting = (entries: readonly KnownEntry[]): KnownEntry[] => {
  const newest = new Map<string, number>();
  for (const one of entries) {
    const key = entryKinds.valueKey(one);
    if (key !== undefined) newest.set(key, Math.max(one.stamp, newest.get(key) ?? 0));
  }
  return entries.filter((one) => {
    const key = entryKinds.valueKey(one);
    return key === undefined || newest.get(key) === one.stamp;
  });
};

const isSame = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.toSorted().join() === b.toSorted().join();

const messages = ({ entries }: ReadPage): number =>
  entries.filter(({ kind }) => kind === 'msg.user' || kind === 'msg.agent').length;

// Page by page back to the start, the newest first.
const back = async (app: CheckApp, session: string, page: ReadPage): Promise<ReadPage[]> => {
  const [oldest] = page.entries;
  if (!page.older || oldest === undefined) return [page];
  const before = { log: oldest.log, seq: oldest.seq };
  const next = await app.page(session, { seen: page.seen, before });
  must(next.entries.length > 0, 'there is something on a page before another');
  return [page, ...(await back(app, session, next))];
};

export const pageChecks: readonly SharedCheck[] = [
  sharedCheck(
    { section, name: 'the pages of a session, newest first, leave nothing out', needs: 'turns' },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('Message 1');
      const early = await app.page(session);
      const numbers = Array.from({ length: 29 }, (_, at) => String(at + 2));
      // The commands go in one after the other, on one line.
      await Promise.all(numbers.map(async (at) => app.say(session, `Message ${at}`)));
      await app.rest(session, 30);

      const pages = await back(app, session, await app.page(session));
      must(pages.length > 1, 'more than 50 messages are not on one page');
      must(
        pages.every((page) => messages(page) <= pageSize),
        'no page has more than 50 messages',
      );
      must(
        pages.slice(0, -1).every((page) => messages(page) === pageSize),
        'a page is full',
      );
      const all = keys(lasting(pages.flatMap(({ entries }) => entries)));
      must(
        isSame(all, keys(lasting(app.entries(session)))),
        'together they are all there is, once',
      );

      const newer = await app.page(session, { seen: early.seen, newer: true });
      must(newer.older, 'it says so if there is more than a page of new ones');
    },
  ),

  sharedCheck(
    { section, name: 'a page goes back to an old message that an app is after', needs: 'turns' },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('Message 1');
      const numbers = Array.from({ length: 29 }, (_, at) => String(at + 2));
      await Promise.all(numbers.map(async (at) => app.say(session, `Message ${at}`)));
      await app.rest(session, 30);
      const said = app.entries(session).filter(({ kind }) => kind === 'msg.user');
      const [first, second] = said.toSorted((a, b) => a.seq - b.seq);
      if (first === undefined || second === undefined) throw new CheckFailed('nothing was said');

      const { seen, entries } = await app.page(session);
      const older = await app.page(session, { seen, until: { log: second.log, seq: second.seq } });
      must(keys(older.entries)[0] === keys([second])[0], 'it begins with that message');
      must(older.older, 'and there is still an older one');
      const whole = await app.page(session, { seen, until: { log: first.log, seq: first.seq } });
      must(!whole.older, 'back to the first message there is nothing older');
      const own = keys(lasting(app.entries(session)));
      must(isSame(keys(lasting(whole.entries)), own), 'and it is all there is, once');
      const last = said.reduce((one, other) => (one.seq > other.seq ? one : other));
      const near = await app.page(session, { seen, until: { log: last.log, seq: last.seq } });
      must(isSame(keys(near.entries), keys(entries)), 'one on the newest page makes it no shorter');
      const nowhere = await app.page(session, { seen, until: { log: first.log, seq: 1_000_000 } });
      must(isSame(keys(nowhere.entries), keys(entries)), 'one that is not there changes nothing');
    },
  ),

  sharedCheck(
    { section, name: 'after a break an app gets exactly what it has missed', needs: 'turns' },
    async ({ connect }) => {
      const witness = await connect();
      const session = await witness.begin('Hello');
      await witness.rest(session, 1);
      const app = await connect();
      const { seen } = await app.page(session);
      app.close();
      await witness.say(session, 'While you were away');
      await witness.rest(session, 2);

      const rest = await (await connect()).page(session, { seen, newer: true });
      const missed = witness.entries(session).filter(({ log, seq }) => seq > (seen[log] ?? 0));
      must(missed.length > 0, 'something was missed');
      must(
        isSame(keys(lasting(rest.entries)), keys(lasting(missed))),
        'all that is new comes, and nothing else',
      );
      must(!rest.older, 'and that is all of it');
    },
  ),

  sharedCheck(
    { section, name: 'a box that holds less than an app has seen says that it is behind' },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('Hello');
      const { seen } = await app.page(session);
      const ahead = Object.fromEntries(
        Object.entries(seen).map(([log, last]) => [log, last + 1_000_000]),
      );
      const { code } = await app.refusal('session.page', { session, seen: ahead, newer: true });
      must(code === 'behind', `the code is behind, and not ${code}`);
      const lost = { [`${session.slice(0, 22)}.a-log-that-is-lost`]: 1 };
      const other = await app.refusal('session.page', { session, seen: lost });
      must(other.code === 'behind', 'it is behind in a log that it has not got');
    },
  ),

  sharedCheck(
    { section, name: 'a page of a session that is not there is not found' },
    async ({ bench, connect }) => {
      const app = await connect();
      const nobody = { session: `${bench.box}-nobody`, seen: {} };
      const { code } = await app.refusal('session.page', nobody);
      must(code === 'not_found', `the code is not_found, and not ${code}`);
    },
  ),

  sharedCheck(
    {
      section,
      name: 'who stopped a session and had it go on comes with its page, as it came live',
      needs: 'turns',
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await app.begin(bench.long);
      const early = await app.page(session);
      await app.done(session, 'session.stop', { turn: await app.atWork(session) });
      await app.rest(session, 1);
      const go = await app.command(session, 'session.continue', {});
      await app.result(go);
      await app.say(session, 'Hello');
      await app.rest(session, 2);

      const ofChat = new Set(['session.stop', 'session.continue']);
      const asked = app
        .entries()
        .flatMap((one) =>
          one.kind === 'command' && one.body.to === session && ofChat.has(one.body.name)
            ? [one.body.id]
            : [],
        );
      const came = app
        .entries()
        .filter(
          (one) =>
            (one.kind === 'command' || one.kind === 'command.result') &&
            asked.includes(one.body.id),
        );
      must(asked.length === 2, 'a Stop and a Go on were seen');
      const { beside } = await app.page(session);
      must(isSame(keys(beside), keys(came)), 'both are beside the page with their results');
      const { seen } = early;
      const newer = await app.page(session, { seen, newer: true });
      must(isSame(keys(newer.beside), keys(came)), 'and beside what is new since');
    },
  ),
];
