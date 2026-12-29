import type { SignInAnswer } from '@flux/protocol';

import { whenText } from '../list/when-text.ts';
import type { BoxAccount, BoxAccounts } from './box-accounts.ts';
import type { Payer } from './payer-of.ts';
import { payerOf } from './payer-of.ts';

export interface PaysLine {
  text: string;
  // It costs money for each turn, or nobody can say that it does not.
  costs: boolean;
}

const plain = (text: string): PaysLine => ({ text, costs: false });

const stateText = ({ state }: BoxAccount, now: number): string => {
  if (state?.signedIn === false) return ' It is signed out there, so your message will wait.';
  const until = state?.outUntil ?? 0;
  return until > now ? ` It is used up, and can go on ${whenText(until, now)}.` : '';
};

const pickedLine = (account: BoxAccount, now: number): PaysLine => {
  const { name, type } = account;
  const more = stateText(account, now);
  if (type === 'api')
    return { text: `Uses the API account ${name}. It costs per use.${more}`, costs: true };
  if (type === 'subscription') return plain(`Uses the subscription ${name}.${more}`);
  return { text: `Uses ${name}. This app does not know who pays for it.${more}`, costs: true };
};

// With nothing picked a box uses the subscription it used last, or else any that is signed in, and
// never an API account (5-accounts, 2).
const usualLine = ({ using, all }: BoxAccounts, now: number): PaysLine => {
  const signedIn = all.filter(({ state }) => state?.signedIn === true);
  if (using?.type === 'subscription') return pickedLine(using, now);
  const [first, ...others] = signedIn.filter(({ type }) => type === 'subscription');
  if (first !== undefined) {
    if (others.length === 0) return pickedLine(first, now);
    const names = [first, ...others].map(({ name }) => name).join(', ');
    return plain(`Uses one of its subscriptions: ${names}.`);
  }
  const paid = signedIn.find(({ type }) => type === 'api');
  if (paid !== undefined) {
    return plain(
      `This box is signed in to the API account ${paid.name}, which costs per use. It asks you before it uses that.`,
    );
  }
  return plain(
    'This box has not said yet which Claude sign-in it uses. If that costs per use, it asks you first.',
  );
};

const payers: Readonly<Record<Exclude<Payer, 'account'>, string>> = {
  api: 'It costs per use.',
  cloud: 'Your cloud provider charges for it.',
  unknown: 'This app does not know who pays for it.',
};

// Whether it is still there only the box can see.
const allowedLine = (answer: SignInAnswer): PaysLine => {
  const { name, place, address } = answer;
  const payer = payerOf(answer);
  if (payer === 'account') {
    const to = address === undefined || address === null ? '' : `: ${address.origin}`;
    return plain(`Messages go where ${name} in ${place} says, as you allowed${to}.`);
  }
  return {
    text: `If ${name} is still set in ${place}, it is used instead, as you allowed. ${payers[payer]}`,
    costs: true,
  };
};

// Which Claude sign-in a new session on this box will use, and who pays, as far as the box has said.
export const whoPaysText = (accounts: BoxAccounts, now: number): readonly PaysLine[] => [
  accounts.picked === undefined ? usualLine(accounts, now) : pickedLine(accounts.picked, now),
  ...accounts.allowed.map((one) => allowedLine(one)),
];
