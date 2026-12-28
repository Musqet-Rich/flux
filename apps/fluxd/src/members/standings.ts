import type { KeptMemberRecord, MemberType } from '@flux/protocol';

// Who is served (3-security, 2.4), worked out from what is stored. No network and no clock in here.

export interface HeardRecord extends KeptMemberRecord {
  // When this box first got it, by its own clock. The time in a record is for its writer to choose.
  heard: number;
}

// `by` says that `of` was removed, and is not believed. Both are refused until the operator
// settles it.
export interface Claim {
  by: string;
  of: string;
}

export interface MemberList {
  // In the order they came. Whoever these remove is out for good.
  records: readonly HeardRecord[];
  claims: readonly Claim[];
}

// - `stranger`: no record adds it.
// - `removed`: for good.
// - `dispute`: only somebody who is not believed says it was removed.
// - `unanswered`: it was added through removed members only, and nobody has said "keep" yet.
export type Standing = 'stranger' | 'removed' | 'dispute' | 'unanswered' | 'served';

export interface Member {
  id: string;
  key: string;
  type: MemberType;
  // A label for people, as it came. It decides nothing.
  name?: string;
  // The boxes it was added through.
  through: readonly string[];
  // When this box first got a record that adds it. A later record changes nothing about that.
  heard: number;
  standing: Exclude<Standing, 'stranger'>;
  // Who says it was removed and is not believed.
  namedBy: readonly string[];
}

export interface Standings {
  of: (id: string) => Standing;
  members: readonly Member[];
  // Whether it is or was a full box, also if it is refused now (1-log, 2.3).
  isFull: (id: string) => boolean;
}

type Add = Extract<KeptMemberRecord['record'], { kind: 'add' }> & { heard: number };

// Of two types the one that may do less counts (3-security, 2.1).
const power: Record<MemberType, number> = { limited: 0, app: 1, full: 2 };
const leastOf = (adds: readonly Add[], first: Add): MemberType =>
  adds.reduce((least, { type }) => (power[type] < power[least] ? type : least), first.type);

// The newest name. Of two with one time always the same, in whatever order they came.
const nameOf = (adds: readonly Add[]): string | undefined => {
  let newest: { name: string; time: number } | undefined;
  for (const { name, time } of adds) {
    if (name === undefined) continue;
    const isNewer =
      newest === undefined || time > newest.time || (time === newest.time && name > newest.name);
    if (isNewer) newest = { name, time };
  }
  return newest?.name;
};

const group = <T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const there = groups.get(key);
    if (there === undefined) groups.set(key, [item]);
    else there.push(item);
  }
  return groups;
};

const addsIn = (records: readonly HeardRecord[]): Add[] =>
  records.flatMap(({ record, heard }) => (record.kind === 'add' ? [{ ...record, heard }] : []));

// `self` is this box.
export const standings = (self: string, { records, claims }: MemberList): Standings => {
  const removed = new Set(
    records.flatMap(({ record }) => (record.kind === 'remove' ? [record.id] : [])),
  );
  const named = group(claims, ({ of }) => of);
  const judge = (id: string, through: readonly string[]): Member['standing'] => {
    if (removed.has(id)) return 'removed';
    if (named.has(id)) return 'dispute';
    // What was approved at this box stays so if somebody removes the box: `fluxd pair` there has to
    // work, as it is the way back in (3-security, 3.2).
    const isLeft = through.every((box) => box !== self && removed.has(box));
    return isLeft ? 'unanswered' : 'served';
  };
  const describe = (id: string, adds: readonly Add[]): Member[] => {
    const [first] = adds;
    if (first === undefined) return [];
    const name = nameOf(adds);
    const through = [...new Set(adds.map((add) => add.through))].toSorted();
    return [
      {
        id,
        key: first.key,
        type: leastOf(adds, first),
        ...(name === undefined ? {} : { name }),
        through,
        heard: first.heard,
        standing: judge(id, through),
        namedBy: (named.get(id) ?? []).map(({ by }) => by).toSorted(),
      },
    ];
  };
  const members = [...group(addsIn(records), ({ id }) => id)].flatMap(([id, adds]) =>
    describe(id, adds),
  );
  const byId = new Map(members.map((member) => [member.id, member]));
  return {
    members,
    of: (id) => byId.get(id)?.standing ?? (removed.has(id) ? 'removed' : 'stranger'),
    isFull: (id) => byId.get(id)?.type === 'full',
  };
};
