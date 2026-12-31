import type { BoxPresence } from '@flux/protocol';

import type { Member } from '../connection/seam.ts';
import type { Value } from '../connection/value-list.ts';
import { timeAgo } from '../list/time-ago.ts';
import { valuesNow } from './values-now.ts';

export interface BoxRow {
  box: string;
  name: string;
  // Nothing if the box in reach has not said so.
  presence: BoxPresence | undefined;
  // Of fluxd there.
  version: string | undefined;
  // What it said last of its updates.
  update: Extract<Value, { kind: 'box.update' }> | undefined;
  // Missing with a pretend box, which knows of no members.
  member: Member | undefined;
}

type Named = Pick<Member, 'id' | 'name'>;

// A box as the operator calls it, and a device by what it called itself. One without a name that can
// be shown goes by the start of its id.
const nameOf = (values: readonly Value[], { id, name }: Named): string =>
  valuesNow.boxName(values, id) ?? name ?? `No name (${id.slice(0, 6)})`;

const nameOfId = (
  values: readonly Value[],
  members: readonly Member[] | undefined,
  id: string,
): string => nameOf(values, members?.find((one) => one.id === id) ?? { id });

// Every box, full or limited. Who is one is said by the list of members, if there is one: a box that
// was removed is gone from it at once.
const boxes = (
  presences: readonly BoxPresence[],
  values: readonly Value[],
  members: readonly Member[] | undefined,
): BoxRow[] => {
  const listed = members?.filter(({ type }) => type !== 'app').map(({ id }) => id);
  return (listed ?? presences.map(({ box }) => box)).map((box) => {
    const info = values.find((one) => one.kind === 'box.info' && one.box === box);
    return {
      box,
      name: nameOfId(values, members, box),
      presence: presences.find((one) => one.box === box),
      version: info?.kind === 'box.info' ? info.body.version : undefined,
      update: values.filter((one) => one.kind === 'box.update').find((one) => one.box === box),
      member: members?.find(({ id }) => id === box),
    };
  });
};

// When it was first heard of, by the box in reach, or else when its record says that it was added.
const sinceOf = ({ heard, time }: Member): number => heard ?? time;

const newestFirst = (members: readonly Member[]): Member[] =>
  members.toSorted((a, b) => sinceOf(b) - sinceOf(a));

const agoText = (moment: number, now: number): string => {
  const ago = timeAgo(moment, now);
  return ago === 'now' ? 'just now' : `${ago} ago`;
};

// Whom it came in through, and when. A record can claim any time, so only what the box in reach has
// noted itself is said.
const cameIn = (
  { id, through, heard }: Member,
  { values, members, now }: { values: readonly Value[]; members: readonly Member[]; now: number },
): string => {
  const place =
    through === id ? 'The first box' : `Added through ${nameOfId(values, members, through)}`;
  return heard === undefined ? place : `${place}, first heard of ${agoText(heard, now)}`;
};

export const memberRows: {
  nameOf: typeof nameOf;
  nameOfId: typeof nameOfId;
  boxes: typeof boxes;
  newestFirst: typeof newestFirst;
  agoText: typeof agoText;
  cameIn: typeof cameIn;
} = { nameOf, nameOfId, boxes, newestFirst, agoText, cameIn };
