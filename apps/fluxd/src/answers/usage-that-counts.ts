import type { EntryBodies } from '@flux/protocol';
import { ids, settings } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';

type TurnEnd = EntryBodies['turn.ended'];
type Used = NonNullable<TurnEnd['usage']>;

export type UsageFrom = Pick<LogStore, 'turns' | 'settingVersions'>;

// In dollars, for one line of one turn. No turn costs that much. Two costs near the highest number there is
// would add up to none at all, and hide what everything else cost.
const mostCost = 1_000_000;

const isPossible = (field: string, value: unknown): boolean =>
  typeof value !== 'number' || (value >= 0 && !(field === 'cost' && value > mostCost));

// A number below zero would hide what others cost. Without it the rest of the line still counts, and a
// cost that is missing is a price that is not known.
const onlyPossible = (usage: Used): Used =>
  usage.map(({ name, ...rest }) => ({
    name,
    ...Object.fromEntries(
      Object.entries(rest).filter(([field, value]) => isPossible(field, value)),
    ),
  }));

// Whether an account was ever chosen for that box: as current, as next, or by a yes to a sign-in that was
// found there, which makes an account of its own (5-accounts, 2 and 3.6). Ever, and not at the time of the
// turn: only the box itself says when that was. A yes to an address or a proxy makes no account but counts
// here all the same, as the setting does not always tell them apart. The box gains nothing by that.
//
// Each setting is read once, however many turns ask. The box can write as many versions of one as it likes,
// and another account in each turn.
const chosenFor = (store: UsageFrom, box: string): ((account: string) => boolean) => {
  let picked: ReadonlySet<unknown> | undefined;
  const answers = new Map<string, boolean>();
  const readPicked = (): ReadonlySet<unknown> =>
    new Set(
      (['current', 'next'] as const)
        .flatMap((sort) => store.settingVersions(settings.writeName({ sort, box })))
        .map(({ body }) => body.value),
    );
  const hasYes = (id: string): boolean =>
    store
      .settingVersions(settings.writeName({ sort: 'sign-in', box, of: id }))
      .some(({ body }) => settings.resolve('sign-in', body.value, 'limited')?.answer === 'use');
  return (account) => {
    picked ??= readPicked();
    if (picked.has(account)) return true;
    if (!account.startsWith(`${box}.`)) return false;
    const answer = answers.get(account) ?? hasYes(account.slice(box.length + 1));
    answers.set(account, answer);
    return answer;
  };
};

// What each turn of a session used, in order, as far as it counts (3-security, 3.5). Nothing for a turn of
// which that is not known. It follows from the entries alone, and not from the order they came in.
export const usageThatCounts = (
  store: UsageFrom,
  isFull: (box: string) => boolean,
  session: string,
): (Used | undefined)[] => {
  const choices = new Map<string, ReturnType<typeof chosenFor>>();
  const isChosen = (writer: string, account: string): boolean => {
    const chosen = choices.get(writer) ?? chosenFor(store, writer);
    choices.set(writer, chosen);
    return chosen(account);
  };
  // Full boxes are trusted. They also use accounts that nobody chose, as the one they found at their start.
  const counts = (writer: string, { account }: TurnEnd): boolean =>
    isFull(writer) || (typeof account === 'string' && isChosen(writer, account));
  return store.turns(session).map(({ log, body }) => {
    const usage = body.usage ?? undefined;
    // That nothing was used is taken from anybody: a box could as well say 0 for an account that was chosen.
    if (usage === undefined || usage.length === 0) return usage;
    return counts(ids.boxOf(log), body) ? onlyPossible(usage) : undefined;
  });
};
