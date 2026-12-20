import type { SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';

import { parentChoices } from './parent-choices.ts';

// Where a session may be put (ADR 0042 §§ 1, 17, ADR 0063 § 1): live `chain` managers with room
// for its tier, only the Director for a `chain` session, only a Lead for any other, never itself
// or its present parent.

const s = (session: string, extra: Partial<SessionSummary> = {}): SessionSummary => ({
  session,
  title: `T ${session}`,
  repo: '/r',
  branch: 'b',
  harness: 'claude',
  state: 'idle',
  lastSeq: 1,
  updatedAt: 't',
  ...extra,
});

// A Director `m`, a Lead `g` under it with a Builder `c`, an orphaned Lead `o` whose
// Director `x` is archived, a down Lead `d`, and a flat session `f`.
const fleet: SessionSummary[] = [
  s('x', { chain: true, archived: true }),
  s('m', { chain: true }),
  s('g', { chain: true, parent: 'm' }),
  s('c', { parent: 'g' }),
  s('o', { chain: true, parent: 'x' }),
  s('d', { chain: true, parent: 'm', down: true }),
  s('f'),
];

const ids = (list: SessionSummary[]): string[] => list.map((c) => c.session);

test.each([
  ['a flat session: every live Lead', { session: 'f', chain: false }, ['g', 'o']],
  ['a new session: the same', { chain: false }, ['g', 'o']],
  ['a Builder: the other Lead', { session: 'c', parent: 'g', chain: false }, ['o']],
  ['an orphaned Lead: the Director', { session: 'o', parent: 'x', chain: true }, ['m']],
  ['a new Lead: the Director', { chain: true }, ['m']],
  ['a Lead under the Director: nothing', { session: 'g', parent: 'm', chain: true }, []],
  ['the Director: nothing', { session: 'm', chain: true }, []],
])('%s', (_, placing, expected) => {
  expect(ids(parentChoices(fleet, placing))).toEqual(expected);
});

const children = (
  prefix: string,
  parent: string,
  count: number,
  archived = false,
): SessionSummary[] =>
  Array.from({ length: count }, (_, n) => s(`${prefix}${String(n)}`, { parent, archived }));

test('a Lead with 8 live Builders has no room; archived ones do not count', () => {
  const full = [
    ...fleet,
    ...children('g', 'g', 8),
    ...children('o', 'o', 7),
    ...children('ao', 'o', 3, true),
  ];
  expect(ids(parentChoices(full, { session: 'f', chain: false }))).toEqual(['o']);
});

const leads = (count: number): SessionSummary[] =>
  Array.from({ length: count }, (_, n) => s(`l${String(n)}`, { chain: true, parent: 'm' }));

// `m` already has `g` and `d`: 6 more make 8 Leads; a v1.8.0 Builder under it holds no place.
test('the Director counts only its Leads against the cap', () => {
  const room = [...fleet, ...leads(5), s('b', { parent: 'm' })];
  expect(ids(parentChoices(room, { chain: true }))).toEqual(['m']);
  expect(ids(parentChoices([...room, ...leads(6).slice(5)], { chain: true }))).toEqual([]);
});

// The old Director `x` unarchived: flat, its orphan `o` still pointing at it.
const back = [s('x'), ...fleet.slice(1)];

test('an unarchived old Director never goes under its own orphans', () => {
  expect(ids(parentChoices(back, { session: 'x', chain: false }))).toEqual(['g']);
});

test('a cycle in the links still ends the walk', () => {
  const loop = [s('p', { chain: true, parent: 'q' }), s('q', { chain: true, parent: 'p' }), s('f')];
  expect(ids(parentChoices(loop, { session: 'f', chain: false }))).toEqual(['p', 'q']);
});
