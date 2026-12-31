import { expect, test } from 'vitest';

import { readWorld, type ReadWorld } from '../../test/read-world.ts';
import type { LogStore } from '../log/log-store.ts';

// Over the years a manager has thousands of sessions that are closed. They are only counted, so none of them
// is looked up by itself, or fluxd would do nothing else for seconds (6-director, 2).

// The same log, and of which sessions something was asked, once for each time.
const listening = (): { asked: unknown[]; around: (log: LogStore) => LogStore } => {
  const asked: unknown[] = [];
  const note =
    <A extends unknown[], R>(ask: (...given: A) => R) =>
    (...given: A): R => {
      asked.push(...given);
      return ask(...given);
    };
  return {
    asked,
    around: (log) => ({
      ...log,
      values: (kind, session) => {
        asked.push(session);
        return log.values(kind, session);
      },
      activity: note(log.activity),
      lastWords: note(log.lastWords),
      lastReport: note(log.lastReport),
      lastReports: note(log.lastReports),
    }),
  };
};

const names = Array.from({ length: 30 }, (_, at) => `done ${'x'.repeat(at + 1)}`);

interface Many extends ReadWorld {
  readonly closed: readonly string[];
  readonly askedOf: (sessions: readonly string[]) => number;
}

const many = async (role: 'lead' | 'director'): Promise<Many> => {
  const { asked, around } = listening();
  const world = await readWorld(role, { around });
  const { add, settle, erase, manager } = world;
  const lead = role === 'lead' ? manager : add('a lead', 'director');
  const closed = names.map((name) => add(name, lead));
  for (const one of closed.slice(1)) settle(one);
  erase(String(closed[0]));
  add('still open', lead);
  return {
    ...world,
    closed,
    askedOf: (sessions) => asked.filter((one) => sessions.includes(String(one))).length,
  };
};

test.each(['lead', 'director'] as const)(
  'a %s reads its team, and no closed session is looked up',
  async (role) => {
    const { read, closed, askedOf } = await many(role);
    const before = askedOf(closed);
    const { text } = await read();
    expect(text).toContain('Builder "still open"');
    expect(text).not.toContain('"done');
    expect(askedOf(closed) - before).toBe(0);
  },
);

test('of the closed ones only those with news are looked up, and named', async () => {
  const { read, report, closed, askedOf } = await many('lead');
  const [, , told, ...others] = closed as [string, string, string, ...string[]];
  report(told, 'late');
  const before = askedOf(others);
  const { text } = await read();
  expect(text).toContain('Settled, and not listed: 29.');
  expect(text).toMatch(/some have reports that are new to you: "done [^"]+", id \S+ \(1\)/u);
  expect(askedOf(others) - before).toBe(0);
});
