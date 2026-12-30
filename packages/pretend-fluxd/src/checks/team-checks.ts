import type { Requests } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { Bench } from './bench.ts';
import type { CheckApp } from './check-app.ts';
import { must } from './must.ts';
import { openAs } from './open-as.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

type Change = Requests['value.set']['params'];

// A change of one of the shared settings, whatever it is now.
const setting = async (app: CheckApp, name: string, value: unknown): Promise<Change> => {
  const parts = await app.ask('values.list', {});
  const force = app
    .read(parts.flatMap(({ entries }) => entries))
    .find((one) => one.kind === 'setting' && one.body.name === name);
  return { kind: 'setting', stamp: force?.stamp ?? null, body: { name, value } };
};

const set = async (app: CheckApp, name: string, value: unknown): Promise<void> => {
  await app.ask('value.set', await setting(app, name, value));
};

const ordered = async (app: CheckApp, bench: Bench, reportsTo: string): Promise<string> => {
  const args = { agent: bench.agent, title: 'In a team', message: { text: 'Hello' }, reportsTo };
  return app.command(bench.box, 'session.open', args);
};

// Gives the session, or the code of the refusal.
const opened = async (app: CheckApp, id: string): Promise<{ session: string; code: string }> => {
  const { code, answer } = await app.result(id);
  const session = commands.isAnswer('session.open', answer) ? answer.session : '';
  return { session, code: code ?? '' };
};

const open = async (
  app: CheckApp,
  bench: Bench,
  reportsTo: string,
): Promise<{ session: string; code: string }> => opened(app, await ordered(app, bench, reportsTo));

const opens = async (app: CheckApp, bench: Bench, reportsTo: string): Promise<string> => {
  const { session, code } = await open(app, bench, reportsTo);
  must(session !== '', `one is opened under ${reportsTo}, and not refused as ${code}`);
  return session;
};

const refuses = async (
  app: CheckApp,
  bench: Bench,
  { under, as }: { under: string; as: string },
): Promise<void> => {
  const { code } = await open(app, bench, under);
  must(code === as, `under ${under} it is refused as ${as}, and not ${code}`);
};

// A Director of its own, so that nothing hangs on who was there before.
const lead = async (app: CheckApp): Promise<string> => {
  const director = await app.begin('Hello');
  await set(app, 'director', director);
  return director;
};

const settling = (session: string, turn: string): Change => ({
  kind: 'session.mark',
  session,
  stamp: null,
  body: { name: 'place', value: { place: 'settled', turn } },
});

const deleting = (session: string): Change => ({
  kind: 'session.deleted',
  session,
  stamp: null,
  body: { deleted: true },
});

const refusesChange = async (app: CheckApp, change: Change): Promise<string> => {
  const { code, text } = await app.refusal('value.set', change);
  must(code === 'not_allowed', `the code is not_allowed, and not ${code}`);
  must(/^[A-Z].*\.$/u.test(text), 'and the box says why in a sentence');
  return text;
};

export const teamChecks: readonly SharedCheck[] = [
  sharedCheck(
    {
      section: '6-director, 3.1',
      name: 'a Lead opens under the Director and a Builder under a Lead, and nothing under a Builder',
      needs: 'leader',
    },
    async ({ bench, connect }) => {
      const app = await connect();
      await lead(app);
      const first = await opens(app, bench, 'director');
      const builder = await opens(app, bench, first);
      must((await app.row(builder)).reportsTo === first, 'its row says whom it reports to');
      await refuses(app, bench, { under: builder, as: 'not_a_lead' });
      await refuses(app, bench, { under: await app.begin('Hello'), as: 'not_a_lead' });
      await refuses(app, bench, { under: `${bench.box}-nobody`, as: 'no_manager' });
      await set(app, 'director', null);
      await refuses(app, bench, { under: 'director', as: 'no_manager' });
    },
  ),

  sharedCheck(
    {
      section: '6-director, 3.2',
      name: 'no more are open under a Lead than the limit, also when two come together',
      needs: 'leader',
    },
    async ({ bench, connect }) => {
      const app = await connect();
      await lead(app);
      const first = await opens(app, bench, 'director');
      await set(app, 'team-limit', 1);
      const ids = await Promise.all([ordered(app, bench, first), ordered(app, bench, first)]);
      const two = await Promise.all(ids.map(async (id) => opened(app, id)));
      const codes = two.map(({ code }) => code).toSorted();
      must(codes.join() === ',team_full', `one is opened and one is not, and not ${codes.join()}`);
      const builder = two.map(({ session }) => session).join('');
      await app.ask('value.set', deleting(builder));
      await opens(app, bench, first);
    },
  ),

  sharedCheck(
    {
      section: '6-director, 3.4',
      name: 'the Director is not deleted or settled, nor a Lead while it has open Builders',
      needs: 'leader',
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const director = await lead(app);
      const first = await opens(app, bench, 'director');
      const builder = await opens(app, bench, first);
      await app.rest(director, 1);
      await app.rest(first, 1);
      const closing = await Promise.all(
        [director, first].map(async (one) => [
          deleting(one),
          settling(one, await app.running(one)),
        ]),
      );
      const asDirector = await setting(app, 'director', builder);
      await Promise.all(
        [...closing.flat(), asDirector].map(async (change) => refusesChange(app, change)),
      );
      const { deleted, place } = await app.row(first);
      must(typeof deleted !== 'number' && !place, 'nothing was changed');
      must(/\bBuilder\b/u.test(await refusesChange(app, deleting(first))), 'one is not counted');
      const second = await opens(app, bench, first);
      const two = await refusesChange(app, deleting(first));
      must(/\b2\b.*Builders/u.test(two), `it says how many are open, and not ${two}`);
      await app.ask('value.set', deleting(builder));
      await app.ask('value.set', deleting(second));
      await app.ask('value.set', deleting(first));
      must(typeof (await app.row(first)).deleted === 'number', 'without one it can be deleted');
    },
  ),

  sharedCheck(
    {
      section: '6-director, 3.4',
      name: 'a team is settled one by one, the Lead last, and the operator brings it back over the limit',
      needs: 'leader',
    },
    async ({ bench, connect }) => {
      const app = await connect();
      await lead(app);
      const first = await opens(app, bench, 'director');
      const [one, other] = await Promise.all([opens(app, bench, first), opens(app, bench, first)]);
      await Promise.all([first, one, other].map(async (session) => app.rest(session, 1)));
      const settle = async (session: string): Promise<Change> =>
        settling(session, await app.running(session));
      await app.ask('value.set', await settle(one));
      const early = await refusesChange(app, await settle(first));
      must(/\ban open Builder\b/u.test(early), `one keeps the Lead, and not ${early}`);
      await app.ask('value.set', await settle(other));
      await app.ask('value.set', await settle(first));
      must((await app.row(first)).place?.place === 'settled', 'the Lead is settled last');
      await refuses(app, bench, { under: first, as: 'no_manager' });
      await set(app, 'team-limit', 1);
      const back = [first, one, other].map(async (session) => {
        const { stamps } = await app.row(session);
        const body = { name: 'place', value: null };
        await app.ask('value.set', {
          kind: 'session.mark',
          session,
          stamp: stamps?.place ?? null,
          body,
        });
        return (await app.row(session)).place ?? null;
      });
      must(
        (await Promise.all(back)).every((place) => place === null),
        'all of them are back',
      );
      await refuses(app, bench, { under: first, as: 'team_full' });
    },
  ),

  sharedCheck(
    {
      section: '6-director, 3.1',
      name: 'the one that was the Director is like any other once another is, and keeps no Lead',
      needs: 'leader',
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const former = await lead(app);
      const first = await opens(app, bench, 'director');
      const next = await lead(app);
      await app.rest(former, 1);
      must(
        (await app.row(first)).reportsTo === 'director',
        'the Lead reports to the Director still',
      );
      await refusesChange(app, deleting(next));
      await app.ask('value.set', deleting(former));
      must(typeof (await app.row(former)).deleted === 'number', 'the former one can be deleted');
      await opens(app, bench, 'director');
    },
  ),

  sharedCheck(
    {
      section: '6-director, 3.1',
      name: 'one that is opened as the Director is it at once, and only in place of the one that was seen',
      needs: 'leader',
    },
    async ({ bench, connect }) => {
      const app = await connect();
      await lead(app);
      const { stamp } = await setting(app, 'director', null);
      const id = crypto.randomUUID();
      const order = openAs(bench, { id, stamp });
      await app.ask('command.send', order);
      const { session, code } = await opened(app, id);
      must(session !== '', `it is opened, and not refused as ${code}`);
      await app.ask('command.send', order);
      const all = app.entries();
      const made = all.filter((one) => one.kind === 'session.created' && one.session === session);
      const chosen = all.filter(
        (one) =>
          one.kind === 'setting' && one.body.name === 'director' && one.stamp > (stamp ?? -1),
      );
      must(
        made.length === 1 && chosen.length === 1,
        'the same one twice is opened and chosen once',
      );
      const done = all.findIndex((one) => one.kind === 'command.result' && one.body.id === id);
      const first = all.findIndex((one) => chosen.includes(one));
      must(first !== -1 && first < done, 'it is the Director before the box says that it is open');
      await opens(app, bench, 'director');
      const before = (await app.rows()).length;
      const late = openAs(bench, { id: crypto.randomUUID(), stamp });
      await app.ask('command.send', late);
      const refusal = await opened(app, late.id);
      must(
        refusal.code === 'newer',
        `what was seen is not in force now, so newer, not ${refusal.code}`,
      );
      must((await app.rows()).length === before, 'and nothing was opened');
    },
  ),

  sharedCheck(
    {
      section: '6-director, 3.4',
      name: 'an app does not close a session as its manager, and the box says that the operator did it',
      needs: 'turns',
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const session = await app.begin('Hello');
      const id = await app.command(session, 'session.update', { title: 'No', closed: true });
      const { state, code } = await app.result(id);
      must(state === 'refused' && code === 'not_allowed', 'it is refused as not_allowed');
      await app.rest(session, 1);
      const row = await app.row(session);
      must(row.title !== 'No' && !row.place, 'nothing was changed');
      const value = { place: 'settled', by: `${bench.box}-somebody` };
      const body = { name: 'place', value };
      await app.ask('value.set', { kind: 'session.mark', session, stamp: null, body });
      const { place } = await app.row(session);
      must(place?.place === 'settled', 'it is settled');
      must((place.by ?? null) === null, 'and not by the one that the app named');
    },
  ),
];
