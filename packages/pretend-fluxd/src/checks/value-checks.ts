import type { KnownEntry, Requests } from '@flux/protocol';

import type { CheckApp } from './check-app.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

type Change = Requests['value.set']['params'];

const section = '2-messages-versions, 3.3';

const isNamed = (one: KnownEntry, name: string): boolean =>
  one.kind === 'setting' && one.body.name === name;

// The setting in force, as the box gives it.
const setting = async (
  app: CheckApp,
  name: string,
): Promise<{ stamp: number | null; value: unknown }> => {
  const parts = await app.ask('values.list', {});
  const one = app
    .read(parts.flatMap(({ entries }) => entries))
    .find((other) => isNamed(other, name));
  return one?.kind === 'setting'
    ? { stamp: one.stamp, value: one.body.value }
    : { stamp: null, value: undefined };
};

const set = async (app: CheckApp, change: Change): Promise<number> => {
  const [answer] = await app.ask('value.set', change);
  must(answer !== undefined, 'a change is answered');
  return answer.stamp;
};

const settle = 'settle-after';

// A change of that setting to what it is not now.
const change = async (app: CheckApp): Promise<Change> => {
  const { stamp, value } = await setting(app, settle);
  return { kind: 'setting', stamp, body: { name: settle, value: value === 5 ? 6 : 5 } };
};

export const valueChecks: readonly SharedCheck[] = [
  sharedCheck(
    { section, name: 'a changed value is in force, and goes to every app at once' },
    async ({ connect }) => {
      const app = await connect();
      const other = await connect();
      const wanted = await change(app);
      const stamp = await set(app, wanted);
      const after = await setting(app, settle);
      must(after.value === wanted.body['value'], 'the new value is in force');
      must(after.stamp === stamp, 'the answer has the stamp of the new value');
      await Promise.all(
        [app, other].map(async (one) =>
          one.wait('the new value, live', () =>
            one.entries().find((entry) => entry.stamp === stamp && isNamed(entry, settle)),
          ),
        ),
      );
    },
  ),

  sharedCheck(
    { section, name: 'a repeat of a change is answered and not written again' },
    async ({ connect }) => {
      const app = await connect();
      const wanted = await change(app);
      const stamp = await set(app, wanted);
      must((await set(app, wanted)) === stamp, 'the repeat gets the same answer');
      await app.rows();
      const written = app.entries().filter((one) => isNamed(one, settle));
      must(written.length === 1, 'it is written once');
    },
  ),

  sharedCheck(
    { section, name: 'the same value chosen again on purpose is written' },
    async ({ connect }) => {
      const app = await connect();
      const wanted = await change(app);
      const stamp = await set(app, wanted);
      const again = await set(app, { ...wanted, stamp });
      must(again > stamp, 'it is a new choice, with a stamp of its own');
    },
  ),

  sharedCheck(
    { section, name: 'a late change is refused with the value in force' },
    async ({ connect }) => {
      const app = await connect();
      const wanted = await change(app);
      const stamp = await set(app, wanted);
      const late = { ...wanted, body: { name: settle, value: 9 } };
      const { code, entry } = await app.refusal('value.set', late);
      must(code === 'newer', `the code is newer, and not ${code}`);
      const [force] = app.read(entry === undefined ? [] : [entry]);
      must(force?.stamp === stamp, 'the exact entry in force comes with it');
      const { value } = await setting(app, settle);
      must(value === wanted.body['value'], 'the newer choice stands');
    },
  ),

  sharedCheck(
    {
      section: '2-messages-versions, 2.6',
      name: 'a change keeps the fields that the app did not name or know',
    },
    async ({ connect }) => {
      const app = await connect();
      const name = 'notifications';
      const { stamp } = await setting(app, name);
      const first = { name, value: { idle: true, glow: 'green' } };
      const next = await set(app, { kind: 'setting', stamp, body: first });
      await set(app, { kind: 'setting', stamp: next, body: { name, value: { done: true } } });
      const { value } = await setting(app, name);
      const all = new Map(Object.entries(value ?? {}));
      must(all.get('done') === true, 'the field that changes is changed');
      must(all.get('idle') === true, 'one that the change does not name stays');
      must(all.get('glow') === 'green', 'one that nobody knows stays');
    },
  ),

  sharedCheck(
    {
      section: '4-session-life, 2.3',
      name: 'the box itself says when a session was put somewhere',
    },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('Hello');
      const value = { place: 'snoozed', until: Date.now() + 3_600_000, at: 1 };
      const body = { name: 'place', value };
      const stamp = await set(app, { kind: 'session.mark', session, stamp: null, body });
      const mark = await app.wait('the mark, live', () =>
        app.entries(session).find((one) => one.stamp === stamp),
      );
      const { place } = await app.row(session);
      must(typeof place?.at === 'number', 'the place has the time it was set');
      must(Math.abs(place.at - mark.time) < 5000, 'it is by the clock of the box, not of the app');
    },
  ),

  sharedCheck(
    { section: '4-session-life, 2.3', name: 'a title from an app is one line, and the operator’s' },
    async ({ connect }) => {
      const app = await connect();
      const session = await app.begin('Hello');
      await app.rest(session, 1);
      const { active } = await app.row(session);
      const named = { kind: 'session.mark', session, stamp: null } as const;
      const body = { name: 'title', value: '  Mend\tthe gate \n now ', by: session };
      const stamp = await set(app, { ...named, body });
      const mark = await app.wait('the mark, live', () =>
        app.entries(session).find((one) => one.stamp === stamp),
      );
      must(mark.text.includes('"by":null'), 'it says that the operator gave it');
      const row = await app.row(session);
      must(row.title === 'Mend the gate', 'it is one line');
      must(row.active === active, 'a new name is no activity');
      const codes = [' \n ', '\u200B\u202E'].map(async (value) => {
        const none = { ...named, stamp, body: { name: 'title', value } };
        return (await app.refusal('value.set', none)).code;
      });
      must(
        (await Promise.all(codes)).every((code) => code === 'not_allowed'),
        'one of which nothing can be seen is refused',
      );
      must((await app.row(session)).title === 'Mend the gate', 'and changes nothing');
    },
  ),
];
