import type { SearchHit } from '@flux/protocol';

import type { CheckApp } from './check-app.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

const section = '2-messages-versions, 2.4';

// Of one session, as others may say the same. A box that has just begun may still be reading its log,
// and says so. Then it is asked again.
const hitsIn = async (app: CheckApp, session: string, text: string): Promise<SearchHit[]> => {
  const parts = await app.ask('search', { text });
  if (parts.some(({ unfinished }) => unfinished === true)) return hitsIn(app, session, text);
  return parts.flatMap(({ hits }) => hits).filter((hit) => hit.session === session);
};

const markedIn = ({ text, found = [] }: SearchHit): string[] =>
  found.map(({ at, length }) => text.slice(at, at + length));

export const searchChecks: readonly SharedCheck[] = [
  sharedCheck(
    { section, name: 'a message is found by its words, and leads to its place', needs: 'turns' },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('The Zebrafish, crème and all');
      // Until it is given to the agent it is in the queue alone.
      await app.running(session);
      const hits = await hitsIn(app, session, 'creme "zebra');
      const hit = hits.find(({ by }) => by === 'operator');
      must(hit !== undefined, 'the message of the operator is found, whatever its capitals are');
      must(markedIn(hit).join() === 'Zebra,crème', 'it says where the words are');
      must(hit.title === 'A shared check', 'it says what the session is called');
      const { entries } = await app.page(session);
      const at = entries.find(({ log, seq }) => log === hit.place.log && seq === hit.place.seq);
      must(at?.kind === 'msg.user', 'its place is that of the message');
      must((await hitsIn(app, session, 'ebrafish')).length === 0, 'only from the start of a word');
      must(
        (await hitsIn(app, session, 'zebrafish nowhere')).length === 0,
        'all words have to be there',
      );
    },
  ),

  sharedCheck(
    {
      section,
      name: 'a message given twice is found once, where it was given last',
      needs: 'turns',
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await app.begin(bench.long);
      const turn = await app.atWork(session);
      // The agent has it, and as a rule not read it when the turn is stopped. Then it waits again.
      const steer = await app.say(session, 'Zebrafish', 'steer');
      await app.done(session, 'session.stop', { turn });
      await app.rest(session, 1);
      await app.say(session, 'Go on', 'steer');
      await app.wait('the message at the agent', () => {
        const item = app.bodies('queue', session).findLast(({ id }) => id === steer);
        return item?.status === 'given' ? true : undefined;
      });
      const hits = await hitsIn(app, session, 'zebrafish');
      // From what came live, and not from the newest page: if the stop took its time, the agent has
      // written more than a page since it read the message.
      const last = app
        .entries(session)
        .findLast((one) => one.kind === 'msg.user' && one.body.id === steer);
      must(last !== undefined, 'the chat has it');
      must(hits.length > 0, 'it is found');
      must(hits.length === 1, `it is found once, and not ${String(hits.length)} times`);
      const isThere = hits.some(({ place: { log, seq } }) => log === last.log && seq === last.seq);
      must(isThere, 'it leads to where the chat shows it');
    },
  ),

  sharedCheck(
    { section, name: 'a title is found, and nothing of a session that was deleted' },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('Hello');
      const change = { session, stamp: null };
      const body = { name: 'title', value: 'Zebrafish' } as const;
      await app.ask('value.set', { ...change, kind: 'session.mark', body });
      const [hit] = await hitsIn(app, session, 'zebrafish');
      must(hit?.by === 'title' && hit.text === 'Zebrafish', 'its new title is found');
      const old = (await hitsIn(app, session, 'shared check')).filter(({ by }) => by === 'title');
      must(old.length === 0, 'its old title is not');
      await app.ask('value.set', { ...change, kind: 'session.deleted', body: { deleted: true } });
      must((await hitsIn(app, session, 'zebrafish')).length === 0, 'it is out at once');
    },
  ),
];
