import type { MemberRecord } from '@flux/protocol';

import type { Question, Who } from '../connection/seam.ts';
import type { HeldRecord, Said, Vouched } from './member-words.ts';
import { memberWords } from './member-words.ts';
import { shownName } from './shown-name.ts';

const { believed, isVouchedFor, read, removed, removedHere, settled } = memberWords;

type Added = Extract<MemberRecord, { kind: 'add' }>;

const addsIn = (all: readonly Said[]): Map<string, Added[]> =>
  Map.groupBy(
    all.flatMap(({ record }) => (record.kind === 'add' ? [record] : [])),
    ({ id }) => id,
  );

// Also of whom only its own word tells: it may be the only box that is left, and it is used for
// nothing before the answer.
const ofUnnamed = (all: readonly Said[], vouched: Vouched): Said[] => {
  const out = removed(all, vouched);
  return all.filter(({ by }) => by.some((box) => box === vouched.self || !out.has(box)));
};

// The name is the newest of the first of these lists that has the member. One that is named itself
// could swap the names, so that the wrong one is removed: what it says is only used for whom nobody
// tells of that is not named, not even the member itself.
const whoOf =
  (...from: readonly Map<string, Added[]>[]) =>
  (id: string): Who => {
    const adds = from.find((one) => one.has(id))?.get(id) ?? [];
    const newest = adds.toSorted((a, b) => b.time - a.time)[0];
    return { id, type: adds[0]?.type, name: shownName(newest?.name) };
  };

// Members that somebody names as removed, for which that is not settled. Of an id that nobody has
// added there is nothing to ask.
const named = (all: readonly Said[], vouched: Vouched): string[] => {
  const known = addsIn(all);
  const holds = settled(all, vouched);
  return [...removed(all, vouched)].filter(
    (id) => id !== vouched.self && known.has(id) && !holds.has(id),
  );
};

// Whoever names the most comes first: without it, those that only it named are free again.
const mostNamingFirst = (all: readonly Said[], asked: readonly string[]): string[] => {
  const about = new Set(asked);
  const counts = new Map<string, number>();
  for (const { record, by } of all) {
    if (record.kind !== 'remove' || !about.has(record.id)) continue;
    for (const box of by) if (box !== record.id) counts.set(box, (counts.get(box) ?? 0) + 1);
  }
  return asked.toSorted((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
};

const isOpen = (held: readonly HeldRecord[], vouched: Vouched): boolean =>
  named(read(held), vouched).length > 0;

// What the operator is asked (3-security, 2.4): of each member that this app has learnt of, whether
// to keep it, and of each that is named as removed, who of them is out. `waiting` are those that are
// to be kept, and nobody has been told so yet.
const open = (
  held: readonly HeldRecord[],
  vouched: Vouched,
  waiting: readonly string[],
): Question[] => {
  const all = read(held);
  const [sure, known] = [addsIn(believed(all, vouched)), addsIn(all)];
  const here = removedHere(all, vouched);
  const [out, holds] = [removed(all, vouched), settled(all, vouched)];
  const told = addsIn(ofUnnamed(all, vouched));
  const who = whoOf(sure, told, known);
  const disputes = mostNamingFirst(all, named(all, vouched)).map((id): Question => {
    const by = all.flatMap((one) =>
      one.record.kind === 'remove' && one.record.id === id ? one.by : [],
    );
    return {
      is: 'named',
      member: who(id),
      by: [...new Set(by)].filter((box) => box !== id && !here.has(box)).map((box) => who(box)),
    };
  });
  const members = [...told].flatMap(([id, adds]): Question[] => {
    if (id === vouched.self || out.has(id)) return [];
    // No box serves it any more, until it is said again that it stays.
    const isLeft = adds.every(({ through }) => through !== id && holds.has(through));
    if (isVouchedFor(vouched, id) && (!isLeft || waiting.includes(id))) return [];
    const through = adds.find((one) => one.through !== id)?.through;
    return [
      {
        is: 'new',
        member: who(id),
        through: through === undefined ? through : who(through),
        isLeft,
      },
    ];
  });
  return [...disputes, ...members];
};

// What it calls itself, for a sentence.
const whoIs = (held: readonly HeldRecord[], vouched: Vouched, id: string): Who => {
  const all = read(held);
  const lists = [believed(all, vouched), ofUnnamed(all, vouched), all];
  return whoOf(...lists.map((one) => addsIn(one)))(id);
};

export const memberQuestions: { isOpen: typeof isOpen; open: typeof open; whoIs: typeof whoIs } = {
  isOpen,
  open,
  whoIs,
};
