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

// Members that somebody names as removed, for which that is not settled. Of an id that nobody has
// added there is nothing to ask.
const named = (all: readonly Said[], vouched: Vouched): string[] => {
  const known = addsIn(all);
  const holds = settled(all, vouched);
  return [...removed(all, vouched)].filter(
    (id) => id !== vouched.self && known.has(id) && !holds.has(id),
  );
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
  const known = addsIn(all);
  const here = removedHere(all, vouched);
  const [out, holds] = [removed(all, vouched), settled(all, vouched)];
  const who = (id: string): Who => {
    const adds = known.get(id) ?? [];
    const newest = adds.toSorted((a, b) => b.time - a.time)[0];
    return { id, type: adds[0]?.type, name: shownName(newest?.name) };
  };
  const disputes = named(all, vouched).map((id): Question => {
    const by = all.flatMap((one) =>
      one.record.kind === 'remove' && one.record.id === id ? one.by : [],
    );
    return {
      is: 'named',
      member: who(id),
      by: [...new Set(by)].filter((box) => box !== id && !here.has(box)).map((box) => who(box)),
    };
  });
  const members = [...addsIn(believed(all, vouched))].flatMap(([id, adds]): Question[] => {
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

export const memberQuestions: { isOpen: typeof isOpen; open: typeof open } = { isOpen, open };
