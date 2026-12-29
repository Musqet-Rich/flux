import type { MemberRecord } from '@flux/protocol';
import { memberRecord } from '@flux/protocol';

// Who said what of whom, and whose word counts (3-security, 2.4).

export interface HeldRecord {
  // As it came, character for character. That is also how it is passed on.
  text: string;
  // The boxes that brought it, and this app itself if the operator said it here.
  by: readonly string[];
}

// Whom the operator has vouched for on this app.
export interface Vouched {
  // This app: its word is the operator's.
  self: string;
  // The box it was paired at.
  paired: string;
  // The members for which "Keep or remove?" was answered with "Keep".
  kept: readonly string[];
}

export interface Said extends HeldRecord {
  record: MemberRecord;
}

const read = (held: readonly HeldRecord[]): Said[] =>
  held.flatMap((one) => {
    const reading = memberRecord(one.text);
    return reading.ok ? [{ ...one, record: reading.value.record }] : [];
  });

// The members that the operator removed on this app. That is for good.
const removedHere = (all: readonly Said[], { self }: Vouched): Set<string> =>
  new Set(
    all.flatMap(({ record, by }) =>
      record.kind === 'remove' && by.includes(self) ? [record.id] : [],
    ),
  );

// Whoever is named as removed, by the operator here or by anyone. The operator has not been asked, so until then neither
// the box named nor anything that only it brought is used. Once the operator has removed a box, those
// that only it had named are free.
const removed = (all: readonly Said[], vouched: Vouched): Set<string> => {
  const here = removedHere(all, vouched);
  return new Set(
    all.flatMap(({ record, by }) =>
      record.kind === 'remove' && by.some((box) => !here.has(box)) ? [record.id] : [],
    ),
  );
};

const isVouchedFor = ({ paired, kept }: Vouched, box: string): boolean =>
  box === paired || kept.includes(box);

// What the operator has told here, or a box that nobody names. The word of a box on itself is none, or
// a removed box could bring a machine of its own that then speaks for itself. That of a box for
// which the operator has vouched is one.
const believed = (all: readonly Said[], vouched: Vouched): Said[] => {
  const out = removed(all, vouched);
  return all.filter(({ by, record }) =>
    by.some(
      (box) =>
        box === vouched.self ||
        (!out.has(box) &&
          (isVouchedFor(vouched, box) || record.kind !== 'add' || box !== record.id)),
    ),
  );
};

// Whether the word of this box counts without the other one: it was not added through that one.
const isApart = (
  all: readonly Said[],
  paired: string,
  [box, other]: readonly [string, string],
): boolean =>
  box === paired ||
  all.every(({ record }) => record.kind !== 'add' || record.id !== box || record.through !== other);

// The removals that hold: those of the operator, and those that two boxes tell of. For both the
// operator has vouched, and neither is named itself nor came in through the other.
const settled = (all: readonly Said[], vouched: Vouched): Set<string> => {
  const out = removed(all, vouched);
  const tellers = new Map<string, Set<string>>();
  for (const { record, by } of all) {
    if (record.kind !== 'remove') continue;
    const told = tellers.get(record.id) ?? new Set();
    for (const box of by) if (!out.has(box) && isVouchedFor(vouched, box)) told.add(box);
    tellers.set(record.id, told);
  }
  const { paired } = vouched;
  const byTwo = [...tellers].filter(([, told]) =>
    [...told].some((one) =>
      [...told].some(
        (two) =>
          one !== two && isApart(all, paired, [one, two]) && isApart(all, paired, [two, one]),
      ),
    ),
  );
  return new Set([...removedHere(all, vouched), ...byTwo.map(([id]) => id)]);
};

export const memberWords: {
  read: typeof read;
  removedHere: typeof removedHere;
  removed: typeof removed;
  believed: typeof believed;
  settled: typeof settled;
  isVouchedFor: typeof isVouchedFor;
} = { read, removedHere, removed, believed, settled, isVouchedFor };
