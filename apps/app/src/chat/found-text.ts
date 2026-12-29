import type { FoundSignIn, SignInAnswer } from '@flux/protocol';
import { settings } from '@flux/protocol';

import type { Value } from '../connection/value-list.ts';
import { payerOf } from '../new/payer-of.ts';
import { payerText } from '../new/payer-text.ts';
import { placeText } from '../new/place-text.ts';

export interface FoundText {
  // The name of the setting with the answer.
  setting: string;
  // Of the answer that was there when this was drawn, or `null` if there was none.
  seen: number | null;
  title: string;
  // Where it is, and where it sends what.
  where: readonly string[];
  pays: string;
  // It costs, or nobody can say that it does not.
  costs: boolean;
  // What an answer is good for, and the one that was given before.
  reach: readonly string[];
  // What each answer writes. Missing if it cannot be given.
  use: SignInAnswer | undefined;
  leave: SignInAnswer | undefined;
}

const reachText = (from: string, box: string): string => {
  if (from === 'environment' || from === 'person') {
    return `Your answer holds for every session on ${box}.`;
  }
  if (from === 'repo') return `Your answer holds for every session in this repo on ${box}.`;
  return from === 'managed'
    ? 'Whoever manages this computer has set it, and Flux cannot leave it out. If you do not want it, have it removed there.'
    : 'This app does not know how far your answer reaches.';
};

const addressLines = ({ address }: FoundSignIn): readonly string[] => {
  if (address === undefined || address === null) return [];
  const { origin, hasPath, hash } = address;
  const to = origin ?? 'an address that is not shown';
  const path = origin !== null && hasPath ? ' and a path' : '';
  return [
    `Your messages, and the sign-in that pays for them, would go to ${to}${path}.`,
    ...(origin === null || hash === null
      ? ['You cannot agree to this address, as there is more in it than Flux may show.']
      : []),
  ];
};

// Only of what was shown: the box asks again if the address is another by then.
const answersTo = ({
  name,
  place,
  from,
  address,
}: FoundSignIn): Pick<FoundText, 'use' | 'leave'> => {
  const about = { name, place, from };
  const canLeave = from === 'environment' || from === 'person' || from === 'repo';
  if (address === undefined || address === null) {
    return {
      use: { answer: 'use', ...about },
      leave: canLeave ? { answer: 'picked', ...about } : undefined,
    };
  }
  const { origin, hasPath, hash } = address;
  const full = origin === null || hash === null ? undefined : { origin, hasPath, hash };
  const leave: SignInAnswer = { answer: 'picked', ...about, ...(full && { address: full }) };
  return {
    use: full && { answer: 'use', ...about, address: full },
    leave: canLeave ? leave : undefined,
  };
};

// The box asks again about what ran out or was refused, however it was answered before.
const beforeText = (
  { stamp }: Value,
  { answer }: SignInAnswer,
  state: Value | undefined,
): string => {
  if (answer !== 'use') return 'Your last answer: no.';
  if (state?.kind !== 'account.state' || state.stamp <= stamp) return 'Your last answer: yes.';
  if (!state.body.signedIn) return 'You said yes to it, but it was refused since then.';
  return typeof state.body.outUntil === 'number'
    ? 'You said yes to it, but it was used up since then.'
    : 'Your last answer: yes.';
};

// Something the box found that Claude would use, in words: what, where and who would pay. A box
// never says more of it than its name, so there is no key here to show (5-accounts, 3.6).
export const foundText = (
  found: FoundSignIn,
  values: readonly Value[],
  owner: string,
  box: string,
): FoundText => {
  const setting = settings.writeName({ sort: 'sign-in', box: owner, of: found.id });
  const before = values.find((one) => one.kind === 'setting' && one.body.name === setting);
  const said =
    before?.kind === 'setting' ? settings.resolve('sign-in', before.body.value, 'full') : null;
  const payer = payerOf(found);
  // What it came to stands there as if it was an account of its box.
  const state = values.find(
    (one) =>
      one.kind === 'account.state' &&
      one.box === owner &&
      one.body.account === `${owner}.${found.id}`,
  );
  return {
    setting,
    seen: before?.stamp ?? null,
    title: found.name,
    where: [`Found in ${placeText(found)}.`, ...addressLines(found)],
    pays: payerText(payer),
    costs: payer !== 'account',
    reach: [
      reachText(found.from, box),
      ...(before === undefined || said === null ? [] : [beforeText(before, said, state)]),
    ],
    ...answersTo(found),
  };
};
