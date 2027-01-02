import type { BoxAccounts } from '../new/box-accounts.ts';
import { type WhyOut, whyOut } from '../new/why-out.ts';
import type { WhyWaits } from './why-waits.ts';

const again = 'Look again';

const outText = ({ isRefused, isBack, when }: WhyOut, hasQueue: boolean): WhyWaits => {
  const what = isRefused ? 'The payment for the account was refused' : 'The account is used up';
  if (hasQueue)
    return { text: `${what}. It ${isBack ? 'continues' : 'tries again'} ${when}.`, goOn: again };
  const text = isBack
    ? `${what}, and can be used again ${when}. Let it go on, and it does so then.`
    : `${what}. Let it go on, and it tries again ${when}.`;
  return { text, goOn: 'Go on' };
};

// One word of the box for three things, which what it says of its accounts tells apart.
export const noAccount = (
  accounts: BoxAccounts,
  name: string,
  now: number,
  hasQueue: boolean,
): WhyWaits => {
  const signedIn = accounts.all.filter(({ state }) => state?.signedIn === true);
  const { picked } = accounts;
  const isIn = picked === undefined ? signedIn.length > 0 : picked.state?.signedIn === true;
  if (!isIn) {
    return {
      text: `Claude Code is not signed in on ${name}${picked === undefined ? '' : ` with ${picked.name}`}. Sign in on that computer itself, in its own terminal:`,
      command: 'claude auth login',
      goOn: again,
    };
  }
  const meant = picked === undefined ? signedIn : [picked];
  const [first] = meant
    .flatMap(({ state }) => state ?? [])
    .filter(({ outUntil }) => (outUntil ?? 0) > now)
    .toSorted((a, b) => (a.outUntil ?? 0) - (b.outUntil ?? 0));
  const out = whyOut(first, now);
  if (out !== undefined) return outText(out, hasQueue);
  const paid = picked === undefined ? signedIn.filter(({ type }) => type === 'api') : [];
  return paid.length === 0
    ? { text: `No account can be used on ${name} now.`, goOn: again }
    : {
        text: `${name} is signed in to an API account only. It is not used unless you pick it for this box.`,
        accounts: paid,
        goOn: again,
      };
};
