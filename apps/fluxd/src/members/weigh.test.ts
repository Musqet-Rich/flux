import type { KeptMemberRecord } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { HeardRecord, MemberList } from './standings.ts';
import { standings } from './standings.ts';
import type { Brought, Weighed } from './weigh.ts';
import { weigh } from './weigh.ts';

// The names of 3-security, 2.4: B is this box, A and C are honest, T is a thief.

const add = (
  id: string,
  through = 'B',
  type: 'full' | 'app' | 'limited' = 'full',
): KeptMemberRecord => ({
  text: `add ${id} ${through} ${type}`,
  record: { kind: 'add', id, through, key: id, type, time: 1 },
});
const remove = (id: string): KeptMemberRecord => ({
  text: `remove ${id}`,
  record: { kind: 'remove', id },
});
const odd: KeptMemberRecord = { text: 'odd', record: { kind: 'unknown' } };
const list = (
  records: readonly KeptMemberRecord[],
  claims: MemberList['claims'] = [],
): MemberList => ({ records: records.map((one) => ({ ...one, heard: 1 })), claims });
const from = (id: string, ...records: readonly KeptMemberRecord[]): Brought => ({
  from: id,
  records,
});

const after = (before: MemberList, { records, claims }: Weighed): MemberList => ({
  records: [...before.records, ...records.map((one): HeardRecord => ({ ...one, heard: 2 }))],
  claims: [...before.claims, ...claims],
});
const texts = ({ records }: Weighed): string[] => records.map(({ text }) => text);
const network = list([add('B'), add('A'), add('C'), add('T')]);

test('takes what is new from a member that nobody names, what it does not know too', () => {
  const result = weigh('B', network, [from('A', add('A'), add('N', 'A'), odd, add('N', 'A'))]);
  expect(texts(result)).toEqual(['add N A full', 'odd']);
  expect(result.claims).toEqual([]);
});

test('the example of the design: each says that the other was removed', () => {
  const both = [from('A', remove('T'), add('N', 'A')), from('T', remove('A'), add('M', 'T'))];
  const result = weigh('B', network, both);
  expect(result.records).toEqual([]);
  expect(result.claims).toEqual([
    { by: 'A', of: 'T' },
    { by: 'T', of: 'A' },
  ]);
  // C, whom nobody names, says so too.
  const withC = weigh('B', network, [...both, from('C', remove('T'))]);
  expect(texts(withC)).toEqual(['remove T']);
  const who = standings('B', after(network, withC));
  expect([who.of('T'), who.of('A'), who.of('C')]).toEqual(['removed', 'dispute', 'served']);
});

test('C may come later, and frees nobody', () => {
  const before = after(
    network,
    weigh('B', network, [from('T', remove('A')), from('A', remove('T'))]),
  );
  const who = standings('B', after(before, weigh('B', before, [from('C', remove('T'))])));
  expect([who.of('T'), who.of('A')]).toEqual(['removed', 'dispute']);
});

test('one that was named earlier is not believed later either', () => {
  const before = list([add('B'), add('A'), add('C')], [{ by: 'T', of: 'A' }]);
  const result = weigh('B', before, [from('A', remove('C'), add('N', 'A'))]);
  expect(result).toEqual({ records: [], ignored: [], claims: [{ by: 'A', of: 'C' }] });
  expect(weigh('B', after(before, result), [from('A', remove('C'))]).claims).toEqual([]);
});

test('nor does its word leave anybody without the member they were added through', () => {
  const records = [add('B'), add('A'), add('T'), add('U', 'T')];
  const before = list(records, [{ by: 'T', of: 'A' }]);
  const result = weigh('B', before, [from('A', remove('T')), from('U', add('N', 'U'))]);
  expect(texts(result)).toEqual(['add N U full']);
});

test('one that names itself is named', () => {
  const result = weigh('B', network, [from('A', remove('A'), add('N', 'A'))]);
  expect(result).toEqual({ records: [], ignored: [], claims: [{ by: 'A', of: 'A' }] });
});

test.each([
  ['a limited member', add('X', 'B', 'limited'), 'X'],
  ['one that is removed', remove('A'), 'A'],
  ['one that waits for an answer', add('X', 'gone'), 'X'],
  ['this box itself', odd, 'B'],
  ['a stranger', odd, 'X'],
])('nothing counts from %s, its claims neither', (_, record, id) => {
  const before = list([...network.records, record, remove('gone')]);
  const result = weigh('B', before, [from(id, remove('C'), add('N', id))]);
  expect(result).toEqual({ records: [], ignored: [], claims: [] });
});

test('nor does it make somebody else one that is named', () => {
  const before = list([...network.records, add('L', 'B', 'limited')]);
  const result = weigh('B', before, [from('L', remove('A')), from('A', add('N', 'A'))]);
  expect(texts(result)).toEqual(['add N A full']);
});

test('one left without the member it was added through, just now, is not believed', () => {
  const before = list([...network.records, add('U', 'T')]);
  const news = [from('C', remove('T')), from('U', remove('A'), add('N', 'U'))];
  for (const brought of [news, news.toReversed()]) {
    const result = weigh('B', before, brought);
    expect(texts(result)).toEqual(['remove T']);
    expect(result.claims).toEqual([{ by: 'U', of: 'A' }]);
  }
});

const every = <T>(items: readonly T[]): T[][] =>
  items.reduce<T[][]>((sets, item) => sets.concat(sets.map((set) => [...set, item])), [[]]);

// Honest A and C know of any of the removals, the thieves T and U lie in every way, and any of them
// may come during the wait.
const cases = every(['T', 'U']).flatMap((knownToA) =>
  every(['T', 'U']).flatMap((knownToC) =>
    every(['A', 'B', 'C']).flatMap((liesOfT) =>
      every(['A', 'C']).flatMap((liesOfU) =>
        every([
          from('A', ...knownToA.map((id) => remove(id)), add('N', 'A')),
          from('C', ...knownToC.map((id) => remove(id))),
          from('T', ...liesOfT.map((id) => remove(id)), add('M', 'T')),
          from('U', ...liesOfU.map((id) => remove(id))),
        ]),
      ),
    ),
  ),
);

const world = list([add('B'), add('A'), add('C'), add('T'), add('U')]);

const wrongIn = (brought: readonly Brought[]): string[] => {
  const end = after(world, weigh('B', world, brought));
  const who = standings('B', end);
  const names = brought.map(({ from: by, records }) => ({
    by,
    of: records.flatMap(({ record }) => (record.kind === 'remove' ? [record.id] : [])),
  }));
  const named = new Set(names.flatMap(({ of }) => of));
  const wrong: string[] = [];
  for (const { id, standing } of who.members) {
    if ((standing === 'served') === named.has(id)) wrong.push(`${id} is ${standing}`);
  }
  // What each of them brought besides.
  for (const [by, id] of [
    ['A', 'N'],
    ['T', 'M'],
  ] as const) {
    const isExpected = names.some((one) => one.by === by) && !named.has(by);
    if ((who.of(id) !== 'stranger') !== isExpected) wrong.push(`${id} is ${who.of(id)}`);
  }
  // Out for good only by the word of somebody whom nobody names.
  for (const id of ['A', 'B', 'C', 'T', 'U']) {
    const isFinal = names.some(({ by, of }) => !named.has(by) && of.includes(id));
    if ((who.of(id) === 'removed') !== isFinal) wrong.push(`${id} is ${who.of(id)}, for good`);
  }
  return wrong;
};

test('the model of 3-security, 2.4: whoever is named is not served, and all others are', () => {
  expect(cases).toHaveLength(8192);
  expect(cases.filter((brought) => wrongIn(brought).length > 0)).toEqual([]);
});

const outcome = (brought: readonly Brought[]): string => {
  const { records, claims } = weigh('B', world, brought);
  return JSON.stringify([
    records.map(({ text }) => text).toSorted(),
    claims.map(({ by, of }) => `${by} ${of}`).toSorted(),
  ]);
};

test('in it, the order in which they came changes nothing', () => {
  expect(cases.filter((one) => outcome(one) !== outcome(one.toReversed()))).toEqual([]);
});
