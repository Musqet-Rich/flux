import type { SessionRow } from '@flux/protocol';
import { expect, test } from 'vitest';

import { idOf, madeRow, madeState, noon } from '../../test/made-row.ts';
import { boxValues } from '../../test/box-values.ts';
import type { ValuesView } from '../connection/value-list.ts';
import type { TeamNow } from './team-now.ts';
import { teamNow } from './team-now.ts';

const named = (name: string | null): ValuesView => {
  const value = name === null ? null : idOf(name);
  return { state: 'ready', values: boxValues(['setting', { name: 'director', value }]) };
};
const settled = { place: { place: 'settled', turn: 'turn-1', at: noon } } as const;
const rows: readonly SessionRow[] = [
  madeRow('boss'),
  madeRow('lead', { reportsTo: 'director' }),
  madeRow('put-away', { reportsTo: 'director', ...settled }),
  madeRow('one', { reportsTo: idOf('lead') }),
  madeRow('two', { reportsTo: idOf('lead'), ...settled }),
  madeRow('gone', { reportsTo: idOf('lead'), deleted: noon }),
];
const short = ({ director, leads }: TeamNow): unknown => [
  director?.title,
  leads.map(({ row, open }) => [row.title, open]),
];

test('knows the Director, and of the Leads those that are open, with their open Builders', () => {
  const team = teamNow(rows, named('boss'));
  expect(short(team)).toEqual(['boss', [['lead', 1]]]);
  expect(team).toMatchObject({ isKnown: true, stamp: 1, limit: 8 });
});

test('one that was settled counts again once something happened in it', () => {
  const state = madeState({ turn: { id: 'turn-2', openedBy: 'message' } });
  const back = [...rows, madeRow('three', { reportsTo: idOf('lead'), ...settled, state })];
  expect(short(teamNow(back, named('boss')))).toEqual(['boss', [['lead', 2]]]);
});

test('one that is deleted, not there, or of a kind that may not lead, leads nobody', () => {
  const none = [undefined, [['lead', 1]]];
  expect(short(teamNow(rows, named(null)))).toEqual(none);
  expect(short(teamNow(rows, named('nobody')))).toEqual(none);
  const other = [
    madeRow('boss', { agent: 'pi' }),
    madeRow('lead', { agent: 'pi', reportsTo: 'director' }),
  ];
  expect(short(teamNow(other, named('boss')))).toEqual([undefined, []]);
  expect(short(teamNow([madeRow('boss', { deleted: noon })], named('boss')))).toEqual([
    undefined,
    [],
  ]);
});

test('before a box has said who it is, nobody is known to be it, nor that there is none', () => {
  expect(teamNow(rows, { state: 'loading', values: [] })).toMatchObject({
    isKnown: false,
    director: undefined,
    stamp: null,
  });
});
