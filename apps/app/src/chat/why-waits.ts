import type { SessionRow } from '@flux/protocol';

import type { Value } from '../connection/value-list.ts';
import { boxInfo } from '../model/box-info.ts';
import { modelText } from '../model/model-text.ts';
import type { BoxAccount, BoxAccounts } from '../new/box-accounts.ts';
import { boxAccounts } from '../new/box-accounts.ts';
import { valuesNow } from '../page/values-now.ts';
import { noAccount } from './no-account.ts';

export interface WhyWaits {
  text: string;
  // What to type in a terminal on its box.
  command?: string;
  // Those the operator can pick for its box.
  accounts?: readonly BoxAccount[];
  // The words on the button that has the box go on, if that helps.
  goOn?: string;
  // Whether it helps to let the agent begin anew.
  canClear?: boolean;
}

// `agent`: what the operator calls it. `hasQueue`: a message waits below, or is held there.
type Reason = (name: string, hasQueue: boolean, agent: string) => WhyWaits;

const lookAgain = 'Look again';

// Only with nothing in the queue is the agent told to look and carry on. Else the queue goes.
const goesOn = (hasQueue: boolean): string =>
  hasQueue
    ? 'If you let it go on, it gets the messages below, and is not told to look first or to finish that work.'
    : 'If you let it go on, it looks first how far it came.';

// By code. A map, as a box may send any text.
const reasons: ReadonlyMap<string, Reason> = new Map<string, Reason>([
  [
    'failed',
    () => ({ text: 'Its last turn failed. What went wrong is above.', goOn: 'Try again' }),
  ],
  [
    'cut',
    (_, hasQueue) => ({
      text: `Its work was cut off, and Flux cannot tell how far it came. ${goesOn(hasQueue)}`,
      goOn: 'Go on',
    }),
  ],
  [
    'held',
    () => ({
      text: 'Messages are held here until you say so, as they may be out of date by now.',
      goOn: 'Go on',
    }),
  ],
  [
    'worktree_failed',
    () => ({
      text: 'Its worktree could not be made. What went wrong is above.',
      goOn: 'Try again',
    }),
  ],
  [
    'context_full',
    () => ({
      text: 'Its context is full, so it cannot go on. Clear it, or pick a model with room for more in the details. Then what waits is read.',
      goOn: 'Try again',
      canClear: true,
    }),
  ],
  [
    'sign_in',
    (name, hasQueue, agent) => ({
      text: `${agent} on ${name} would use something that needs your yes or no. Nothing is sent before you answer.${hasQueue ? '' : ' No message waits, so tap "Look again" after your answer to let it go on.'}`,
      goOn: lookAgain,
    }),
  ],
  [
    'no_answer',
    (name, _, agent) => ({
      text: `${agent} on ${name} does not say which account it uses, so nothing is sent. Look again in a moment. If that does not help, its sign-in may have ended, or cannot be read. Then sign in on that computer itself, in its own terminal:`,
      command: 'claude auth login',
      goOn: lookAgain,
    }),
  ],
  [
    'no_agent',
    (name, _, agent) => ({
      text: `Flux found no ${agent} on ${name}. Install it there, then start fluxd again. Your message waits here until then.`,
    }),
  ],
  [
    'service',
    (_, hasQueue) =>
      // It would not look sooner if it was asked to. Its own "carry on" waits in the queue. Without
      // that, as once the operator took it out, it has nothing to send and does not look at all.
      hasQueue
        ? { text: 'The service cannot be reached. It tries again by itself, every few minutes.' }
        : {
            text: 'The service could not be reached, and its work stopped there. Let it go on, and it tries every few minutes.',
            goOn: 'Go on',
          },
  ],
]);

// Two accounts can have one name: a subscription and an API account of the same person.
const fullName = ({ name, type }: BoxAccount): string => {
  if (type === undefined) return name;
  return type === 'api' ? `the API account ${name}` : `the subscription ${name}`;
};

// What Claude Code is signed in to, in place of what is expected.
const otherAccount = ({ picked, using, all }: BoxAccounts, name: string): WhyWaits => {
  const expected = picked ?? using;
  const others = all.filter(({ id, state }) => state?.signedIn === true && id !== expected?.id);
  // Nothing else that the box says tells them apart.
  const isAlike = others.some(
    ({ name: one, type }) => one === expected?.name && type === expected.type,
  );
  const meant = expected === undefined ? 'the account of this box' : fullName(expected);
  return {
    text: `Claude Code on ${name} is not signed in to ${meant}, but to another account, so nothing is sent.${isAlike ? ' It has the same name, as when one person is in two organisations.' : ''} ${others.length === 0 ? 'Sign' : 'Pick one here, or sign'} in to ${meant} on that computer itself, in its own terminal:`,
    command: 'claude auth login',
    accounts: others,
    goOn: lookAgain,
  };
};

// As its box has it now, so it goes once that was mended. An older box has said it above.
const unusable = (
  values: readonly Value[],
  row: Pick<SessionRow, 'owner' | 'agent'>,
  box: string,
): WhyWaits => {
  const { agent, owner } = row;
  const here = boxInfo(values, owner)?.agents?.find(({ id }) => id === agent);
  const text = modelText.troubleText(here?.trouble ?? undefined, { agent, box });
  return {
    text: `${text} Then tap "Look again", and your message is read.`,
    goOn: lookAgain,
  };
};

const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' });
const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });

// The box holds its work and its messages, and with them what it tells the agent about that work.
const wasAway = (name: string, since: number | null, hasQueue: boolean): WhyWaits => {
  const when = since === null ? '' : ` since ${date.format(since)} at ${time.format(since)}`;
  const next = hasQueue ? 'If you let it, it goes on with what waits below.' : goesOn(false);
  return { text: `${name} was away${when}. Go on? ${next}`, goOn: 'Go on' };
};

// Why a session waits for the operator, and what to do about it, for its chat. A question of the
// agent is not among them: it stands above in its own words.
export const whyWaits = (
  { state, owner, agent }: Pick<SessionRow, 'state' | 'owner' | 'agent'>,
  values: readonly Value[],
  now: number,
  hasQueue = true,
): WhyWaits | undefined => {
  if (state?.run !== 'needs_you' && state?.run !== 'waiting_for_account') return undefined;
  const name = valuesNow.boxName(values, owner) ?? 'its box';
  const why = state.why ?? '';
  if (why === 'question') return undefined;
  if (why === 'no_account') {
    return noAccount(boxAccounts(values, owner), name, now, hasQueue);
  }
  if (why === 'away') return wasAway(name, state.awaySince ?? null, hasQueue);
  if (why === 'unusable_agent') return unusable(values, { owner, agent }, name);
  if (why === 'other_account') return otherAccount(boxAccounts(values, owner), name);
  const known = reasons.get(why)?.(name, hasQueue, modelText.agentName(agent));
  if (known !== undefined) return known;
  return {
    text:
      state.run === 'needs_you'
        ? 'It needs you, for a reason this app does not know. Reload this page, or look on its box.'
        : 'It waits for an account, for a reason this app does not know. Reload this page, or look on its box.',
  };
};
