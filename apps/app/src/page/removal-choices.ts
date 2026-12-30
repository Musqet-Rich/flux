import type { Member, Removal } from '../connection/seam.ts';
import { memberRows } from './member-rows.ts';

export interface RemovalChoice {
  member: Member;
  // Why it cannot be removed with the other one, if so.
  stays: 'this_device' | 'in_reach' | undefined;
  isTicked: boolean;
}

export interface RemovalFrom {
  members: readonly Member[];
  // The one that is removed in any case.
  member: string;
  // This app, and the box that it is connected to.
  self: string;
  inReach: string | undefined;
  // Since when it was lost, by the clock of the box. Nothing if it was not.
  since: number | undefined;
  // What the operator has ticked or unticked.
  chosen: ReadonlyMap<string, boolean>;
}

const isFull = ({ type }: Member): boolean => type === 'full';

// Whether nothing would be left to remove it from: what is kept is written at another full box
// (3-security, 3.3).
const isLastFull = (members: readonly Member[], id: string): boolean =>
  members.some((one) => one.id === id && isFull(one)) &&
  members.filter((one) => isFull(one)).length === 1;

const staysOf = (id: string, { self, inReach }: RemovalFrom): RemovalChoice['stays'] => {
  if (id === self) return 'this_device';
  return id === inReach ? 'in_reach' : undefined;
};

// Everyone but the one that is removed, the newest first. Ticked is only who was first heard of since
// the loss, and never this app nor the box in reach. If nobody knows when, it is not ticked.
const list = (from: RemovalFrom): RemovalChoice[] => {
  const { members, member, since, chosen } = from;
  return memberRows
    .newestFirst(members)
    .filter(({ id }) => id !== member)
    .map((one) => {
      const stays = staysOf(one.id, from);
      const isNew = since !== undefined && one.heard !== undefined && one.heard >= since;
      return {
        member: one,
        stays,
        isTicked: stays === undefined && (chosen.get(one.id) ?? isNew),
      };
    });
};

const removal = (member: string, choices: readonly RemovalChoice[]): Removal => ({
  members: [member, ...choices.flatMap((one) => (one.isTicked ? [one.member.id] : []))],
  keep: choices.flatMap((one) => (one.isTicked ? [] : [one.member.id])),
});

// One full box has to stay, or nothing is left of the network.
const leavesNone = (members: readonly Member[], { members: out }: Removal): boolean =>
  members.some((one) => isFull(one)) &&
  members.every((one) => !isFull(one) || out.includes(one.id));

export const removalChoices: {
  isLastFull: typeof isLastFull;
  list: typeof list;
  removal: typeof removal;
  leavesNone: typeof leavesNone;
} = { isLastFull, list, removal, leavesNone };
