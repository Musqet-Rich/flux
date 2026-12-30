import type { SessionRow } from '@flux/protocol';
import { expect, test } from 'vitest';

import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { inbox } from './inbox.ts';
import { rowLine } from './row-line.ts';

const place = { place: 'settled', turn: 'turn-1', at: noon } as const;
const lead = (more: Partial<SessionRow> = {}): SessionRow =>
  madeRow('lead', { reportsTo: 'director', ...more });
const builder = (name: string, more: Partial<SessionRow> = {}): SessionRow =>
  madeRow(name, { reportsTo: idOf('lead'), ...more });

const by = (who: string | null): SessionRow => builder('a', { place: { ...place, by: who } });

// What the row of each says, by its title.
const lines = (
  rows: SessionRow[],
  state: 'ready' | 'loading' = 'ready',
): Record<string, string> => {
  const all = inbox(
    rows.filter(({ deleted }) => typeof deleted !== 'number'),
    {
      now: noon,
      settleAfter: 3,
      director: idOf('boss'),
      leads: new Set(),
      everyone: { sessions: rows, state },
    },
  );
  return Object.fromEntries(
    Object.values(all)
      .flat()
      .map((item) => [item.row.title, rowLine.text(item, noon, false)]),
  );
};

test('a Builder that is open says first that its Lead is settled, deleted or gone', () => {
  const state = madeState({ run: 'needs_you', why: 'question' });
  const a = builder('a', { state });
  expect(lines([lead({ place }), a])['a']).toBe('Its Lead is settled. Has a question for you');
  expect(lines([lead({ deleted: noon }), a])['a']).toMatch(/^Its Lead is deleted\. /u);
  expect(lines([a])['a']).toMatch(/^Its Lead is not there any more\. /u);
  // It may still come.
  expect(lines([a], 'loading')['a']).toBe('Has a question for you');
  expect(lines([lead(), a])['lead']).toBe('Finished');
});

test('a Lead that was brought back alone says how many of its Builders are settled', () => {
  const settled = [builder('a', { place }), builder('b', { place })];
  expect(lines([lead(), ...settled])['lead']).toBe('Finished. 2 Builders settled');
  expect(lines([lead(), builder('a', { place }), builder('gone', { deleted: noon })])['lead']).toBe(
    'Finished. 1 Builder settled',
  );
  // With one that is open it has its team below it.
  expect(lines([lead(), ...settled, builder('c')])['lead']).toBe('Finished');
});

test('one that a manager settled says which by its title, and one of the operator does not', () => {
  expect(lines([lead(), by(idOf('lead'))])['a']).toBe('Settled by “lead”');
  expect(lines([lead({ title: ' ' }), by(idOf('lead'))])['a']).not.toContain(idOf('lead'));
  expect(lines([lead(), by(idOf('gone'))])['a']).toBe('Settled by its manager');
  expect(lines([lead(), by(null)])['a']).toBe('Settled');
});
