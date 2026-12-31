import { whenText } from '../list/when-text.ts';
import type { BoxAccounts } from '../new/box-accounts.ts';
import type { WhyWaits } from './why-waits.ts';

const again = 'Look again';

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
  const until = Math.min(
    ...meant.map(({ state }) => state?.outUntil ?? 0).filter((time) => time > now),
  );
  if (Number.isFinite(until)) {
    const when = whenText(until, now);
    return hasQueue
      ? { text: `The account is used up. It continues ${when}.`, goOn: again }
      : {
          text: `The account is used up, and can be used again ${when}. Let it go on, and it does so then.`,
          goOn: 'Go on',
        };
  }
  const paid = picked === undefined ? signedIn.filter(({ type }) => type === 'api') : [];
  return paid.length === 0
    ? { text: `No account can be used on ${name} now.`, goOn: again }
    : {
        text: `${name} is signed in to an API account only. It is not used unless you pick it for this box.`,
        accounts: paid,
        goOn: again,
      };
};
