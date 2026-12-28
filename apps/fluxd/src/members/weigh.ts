import type { KeptMemberRecord } from '@flux/protocol';

import type { OneType } from './one-type.ts';
import { oneType } from './one-type.ts';
import type { ReadMemberRecord } from './read-record.ts';
import type { Claim, MemberList } from './standings.ts';
import { standings } from './standings.ts';

// The one rule for lists that others bring (3-security, 2.4): whoever is named as removed, by
// anyone, is not served, and nothing it brought is taken. Whoever nobody names is believed.

export interface Brought {
  // The member on whose connection they came.
  from: string;
  // Each `add` with an id that goes with its key.
  records: readonly ReadMemberRecord[];
}

// The records are new, and from members that are believed.
export interface Weighed extends OneType {
  // New, from the others.
  claims: Claim[];
}

const removesIn = (records: readonly KeptMemberRecord[]): string[] =>
  records.flatMap(({ record }) => (record.kind === 'remove' ? [record.id] : []));

// Once for all that came during the wait (1-log, 3.2), and after it for each time one member brings
// something.
export const weigh = (self: string, list: MemberList, brought: readonly Brought[]): Weighed => {
  const before = standings(self, list);
  const canBring = new Set(
    before.members
      .filter(({ id, type, standing }) => {
        const isHeard = standing === 'served' || standing === 'dispute';
        return id !== self && type !== 'limited' && isHeard;
      })
      .map(({ id }) => id),
  );
  const heard = brought.filter(({ from }) => canBring.has(from));
  const named = new Set([
    ...list.claims.map(({ of }) => of),
    ...heard.flatMap(({ records }) => removesIn(records)),
  ]);
  const unnamed = heard.filter(({ from }) => !named.has(from));
  // One that is left without a member it was added through, by what came just now, is not served
  // before the operator has answered. So it is not believed either.
  const removals = unnamed
    .flatMap(({ records }) => records)
    .flatMap(({ text, record }) => (record.kind === 'remove' ? [{ text, record, heard: 0 }] : []));
  const after = standings(self, { ...list, records: [...list.records, ...removals] });
  const isBelieved = ({ from }: Brought): boolean =>
    !named.has(from) && after.of(from) === 'served';

  const texts = new Map(
    heard
      .filter((one) => isBelieved(one))
      .flatMap(({ from, records }) => records.map((one) => [one.text, { from, one }])),
  );
  for (const { text } of list.records) texts.delete(text);
  const claims = new Map(
    heard
      .filter((one) => !isBelieved(one))
      .flatMap(({ from, records }) =>
        removesIn(records).map((of) => [`${from} ${of}`, { by: from, of }]),
      ),
  );
  for (const { by, of } of list.claims) claims.delete(`${by} ${of}`);
  return { ...oneType(list.records, [...texts.values()]), claims: [...claims.values()] };
};
