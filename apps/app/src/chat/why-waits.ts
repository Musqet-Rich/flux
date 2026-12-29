import type { SessionRow } from '@flux/protocol';

import type { Value } from '../connection/value-list.ts';
import { whenText } from '../list/when-text.ts';
import type { BoxAccounts } from '../new/box-accounts.ts';
import { boxAccounts } from '../new/box-accounts.ts';
import { valuesNow } from '../page/values-now.ts';

export interface WhyWaits {
  text: string;
  // What to type in a terminal on its box.
  command?: string;
  // Whether it helps to have the box look again.
  canLook: boolean;
}

// One word of the box for three things, which what it says of its accounts tells apart.
const noAccount = (accounts: BoxAccounts, name: string, now: number): WhyWaits => {
  const signedIn = accounts.all.filter(({ state }) => state?.signedIn === true);
  const { picked } = accounts;
  const isIn = picked === undefined ? signedIn.length > 0 : picked.state?.signedIn === true;
  if (!isIn) {
    return {
      text: `Claude Code is not signed in on ${name}${picked === undefined ? '' : ` with ${picked.name}`}. Sign in there, in a terminal:`,
      command: 'claude auth login',
      canLook: true,
    };
  }
  const meant = picked === undefined ? signedIn : [picked];
  const until = Math.min(
    ...meant.map(({ state }) => state?.outUntil ?? 0).filter((time) => time > now),
  );
  if (Number.isFinite(until)) {
    return { text: `The account is used up. It goes on ${whenText(until, now)}.`, canLook: true };
  }
  const paid = picked === undefined ? signedIn.find(({ type }) => type === 'api') : undefined;
  return paid === undefined
    ? { text: `No account can be used on ${name} now.`, canLook: true }
    : {
        text: `${name} is signed in to the API account ${paid.name} only, and that costs per use. It is not used unless you pick it for this box.`,
        canLook: true,
      };
};

// Why the messages of a session wait, and what to do about it, for its chat.
export const whyWaits = (
  { state, owner }: Pick<SessionRow, 'state' | 'owner'>,
  values: readonly Value[],
  now: number,
): WhyWaits | undefined => {
  if (state?.run !== 'needs_you' && state?.run !== 'waiting_for_account') return undefined;
  const name = valuesNow.boxName(values, owner) ?? 'its box';
  if (state.why === 'no_agent') {
    return {
      text: `Flux found no Claude Code on ${name}. Install it there, then start fluxd again. Your message waits here until then.`,
      canLook: false,
    };
  }
  if (state.why === 'no_account') return noAccount(boxAccounts(values, owner), name, now);
  return undefined;
};
