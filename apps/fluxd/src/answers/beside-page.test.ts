// @full-writes
import type { Requests } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { AnswersWorld } from '../../test/answers-world.ts';
import { answersWorld } from '../../test/answers-world.ts';
import { drafts } from '../../test/drafts.ts';
import type { HandApp } from '../../test/hand-app.ts';
import { person } from '../../test/people.ts';
import { spoil } from '../../test/spoil.ts';
import { logs } from '../log/test/logs.ts';

type Page = Requests['session.page']['result'];

const pageOf = (app: HandApp, session: string, more: object = {}): Page[] =>
  app.parts('session.page', { session, seen: {}, ...more });
const besideOf = (parts: readonly Page[]): string[] => parts.flatMap(({ beside = [] }) => beside);
const liveTo = (app: HandApp): string[] => app.live('entries').flatMap(({ entries }) => entries);

// A manager and one that reports to it, a report, and then a wake that names it and a Stop.
const team = async (): Promise<
  AnswersWorld & { reports: (id: string, status?: string) => void; wakes: (id: string) => void }
> => {
  const world = await answersWorld();
  const { box, append, session } = world;
  const builder = `${box.id}-builder`;
  const body = { agent: 'claude', title: 'B', message: { text: 'Go' }, reportsTo: session };
  append({ kind: 'session.created', session: builder, body });
  return {
    ...world,
    reports: (id, status = 'Done.') => {
      const said = { id, kind: 'done', needs: 'manager', status } as const;
      append({ kind: 'report', session: builder, term: 1, body: said });
    },
    wakes: (id) => {
      const item = { from: 'flux', what: 'wake', status: 'given', message: null };
      append(drafts.queued(session, `wake-${id}`, { ...item, reports: [{ id }] }));
    },
  };
};

test('an app that was not there for a report finds it by the wake, live as after a reload', async () => {
  const { session, append, greeted, reports, wakes } = await team();
  reports('r1');
  const app = greeted();
  pageOf(app, session);
  wakes('r1');
  const by = `app:${'a-phone'.padEnd(22, '_')}`;
  const stop = { id: 'stop', to: session, name: 'session.stop', args: { turn: 't' }, by, until: 5 };
  append({ kind: 'command', body: stop });
  append({ kind: 'command.result', body: { id: 'stop', state: 'done' } });
  const live = liveTo(app);
  const parts = pageOf(greeted(), session);
  const beside = besideOf(parts);
  expect(logs.bodies(beside)).toMatchObject([
    { name: 'session.stop' },
    { state: 'done' },
    { id: 'r1' },
  ]);
  const entries = new Set(parts.flatMap((part) => part.entries));
  expect(live.filter((text) => !entries.has(text)).toSorted()).toEqual(beside.toSorted());
});

test('an app that lost its line gets what goes beside the new entries', async () => {
  const { session, greeted, reports, wakes } = await team();
  const app = greeted();
  const seen = pageOf(app, session).at(-1)?.seen;
  app.gone();
  reports('r1');
  wakes('r1');
  const newer = pageOf(greeted(), session, { seen, newer: true });
  expect(logs.bodies(besideOf(newer))).toMatchObject([{ id: 'r1' }]);
});

test('it comes in the same parts as the rest, and each says whether some was left out', async () => {
  const { session, greeted, reports, wakes } = await team();
  const long = 'x'.repeat(200_000);
  for (const id of ['r1', 'r2', 'r3']) {
    reports(id, long);
    wakes(id);
  }
  const parts = pageOf(greeted(), session);
  expect(parts.length).toBeGreaterThan(1);
  expect(Math.max(...parts.map((part) => JSON.stringify(part).length))).toBeLessThan(270_000);
  expect(besideOf(parts)).toHaveLength(2);
  expect(parts.every(({ besideCut }) => besideCut === true)).toBe(true);
});

test('to an app that has it open, the page that is sent again has it too', async () => {
  const { session, greeted, reports, wakes, box } = await team();
  reports('r1');
  wakes('r1');
  const app = greeted();
  pageOf(app, session);
  const { key } = await person();
  await box.members.add({ key, type: 'full', name: undefined });
  expect(logs.bodies(liveTo(app))).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: 'r1', status: 'Done.' })]),
  );
});

test('a wake that is put right makes its own session late, not those of its reports', async () => {
  const world = await team();
  const { session, box, store, greeted, reports, wakes } = world;
  reports('r1');
  wakes('r1');
  const good = spoil(world, 'wake-r1');
  store.page({ session, seen: {} });
  store.take(good);
  const olderOf = (of: string): unknown => {
    const { seen } = store.page({ session: of, seen: {} }) as Page;
    return pageOf(greeted(), of, { seen, newer: true }).map(({ older }) => older);
  };
  expect(olderOf(session)).toEqual([true]);
  expect(olderOf(`${box.id}-builder`)).toEqual([false]);
});
