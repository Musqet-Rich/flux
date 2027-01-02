import type { SignInAnswer } from '@flux/protocol';

import type { BoxAccount, BoxAccounts } from './box-accounts.ts';
import { payerOf } from './payer-of.ts';
import { payerText } from './payer-text.ts';
import { placeText } from './place-text.ts';
import { usedAccounts } from './used-accounts.ts';
import { type WhyOut, whyOut } from './why-out.ts';

export interface PaysLine {
  text: string;
  // It costs money for each turn, or nobody can say that it does not.
  costs: boolean;
}

const plain = (text: string): PaysLine => ({ text, costs: false });

interface At {
  now: number;
  // Somebody is about to send a message.
  isSending: boolean;
}

// The box finds that out only when it uses it the next time.
const hasEnded = (state: BoxAccount['state'], now: number): boolean =>
  (state?.signInEnds ?? Infinity) <= now;

const outText = ({ isRefused, isBack, when }: WhyOut): string => {
  const what = isRefused ? 'Its payment was refused' : 'It is used up';
  return ` ${what}, and ${isBack ? 'can go on' : 'can be tried again'} ${when}.`;
};

const stateText = ({ state }: BoxAccount, { now, isSending }: At): string => {
  if (state?.signedIn === false) {
    return ` It is signed out there${isSending ? ', so your message will wait' : ''}.`;
  }
  const out = whyOut(state, now);
  return (
    (out === undefined ? '' : outText(out)) +
    (hasEnded(state, now) ? ' Its sign-in may have ended.' : '')
  );
};

const pickedLine = (account: BoxAccount, at: At): PaysLine => {
  const { name, type } = account;
  const more = stateText(account, at);
  if (type === 'api')
    return { text: `Uses the API account ${name}. It costs per use.${more}`, costs: true };
  if (type === 'subscription') return plain(`Uses the subscription ${name}.${more}`);
  return { text: `Uses ${name}. This app does not know who pays for it.${more}`, costs: true };
};

const accountLine = (accounts: BoxAccounts, at: At): PaysLine => {
  const [first, ...others] = usedAccounts(accounts);
  if (first !== undefined) {
    if (others.length === 0) return pickedLine(first, at);
    const names = [first, ...others].map(({ name }) => name).join(', ');
    const ended = [first, ...others].filter(({ state }) => hasEnded(state, at.now));
    const more = ended.map(({ name }) => ` The sign-in to ${name} may have ended.`).join('');
    return plain(`Uses one of its subscriptions: ${names}.${more}`);
  }
  const paid = accounts.all.find(({ type, state }) => type === 'api' && state?.signedIn === true);
  if (paid !== undefined) {
    return plain(
      `This box is signed in to the API account ${paid.name}, which costs per use. It asks you before it uses that.`,
    );
  }
  return plain(
    'This box has not said yet which Claude sign-in it uses. If that costs per use, it asks you first.',
  );
};

// Whether it is still there only the box can see.
const allowedLine = (answer: SignInAnswer): PaysLine => {
  const { name, address } = answer;
  const place = placeText(answer);
  const payer = payerOf(answer);
  if (payer === 'account') {
    const to = address === undefined || address === null ? '' : `: ${address.origin}`;
    return plain(`Messages go where ${name} in ${place} says, as you allowed${to}.`);
  }
  // Of a name that is not known here nobody can say that it takes the place of the account.
  const does = payer === 'unknown' ? 'it counts too' : 'it is used instead';
  return {
    text: `If ${name} is still set in ${place}, ${does}, as you allowed. ${payerText(payer)}`,
    costs: true,
  };
};

// Which Claude sign-in a session on this box will use, and who pays, as far as the box has said. For
// a new session, or for one that is only looked at.
export const whoPaysText = (
  accounts: BoxAccounts,
  now: number,
  { isSending = true }: { isSending?: boolean } = {},
): readonly PaysLine[] => [
  accountLine(accounts, { now, isSending }),
  ...accounts.allowed.map((one) => allowedLine(one)),
];
