import type { FoundSignIn, SignInAnswer } from '@flux/protocol';
import { ids, settings } from '@flux/protocol';

import type { AgreedSignIn, PayingSignIn, RoutingSignIn, SignInFound } from '../agent/agent.ts';
import type { LogStore } from '../log/log-store.ts';
import { foundSignIn } from './found-sign-in.ts';

type Found = SignInFound['others'][number];

export interface Agreement {
  // What the person has to be asked, together. With anything in it, nothing may be sent.
  readonly ask: readonly FoundSignIn[];
  readonly agreed: AgreedSignIn;
  // Who pays in place of the account, if the person said so.
  readonly payer?: FoundSignIn;
}

interface One {
  readonly found: Found;
  readonly told: FoundSignIn;
  readonly answer: SignInAnswer['answer'] | undefined;
}

const isPaying = (one: Found): one is PayingSignIn => one.kind === 'key' || one.kind === 'cloud';
const isRouting = (one: Found): one is RoutingSignIn => !isPaying(one);

// One that ran out or was refused is asked about again, however it was answered before.
const wasRefusedSince = (log: LogStore, box: string, id: string, stamp: number): boolean =>
  log
    .values('account.state')
    .some(
      ({ log: of, stamp: at, body }) =>
        ids.boxOf(of) === box &&
        body.account === `${box}.${id}` &&
        (!body.signedIn || typeof body.outUntil === 'number') &&
        at > stamp,
    );

const answerTo = (log: LogStore, box: string, told: FoundSignIn): One['answer'] => {
  const name = settings.writeName({ sort: 'sign-in', box, of: told.id });
  const entry = log.values('setting').find(({ body }) => body.name === name);
  const answer = settings.resolve('sign-in', entry?.body.value, 'full');
  if (entry === undefined || answer === null) return undefined;
  if (answer.name !== told.name || answer.place !== told.place) return undefined;
  if (!foundSignIn.isSameAddress(told.address, answer.address)) return undefined;
  // Without a hash nobody could tell it from another address that takes its place.
  if (answer.answer === 'use' && told.address && told.address.hash === null) return undefined;
  // These outrank all that Flux could hold against them.
  if (answer.answer === 'picked' && told.from === 'managed') return undefined;
  return wasRefusedSince(log, box, told.id, entry.stamp) ? undefined : answer.answer;
};

// A yes leaves the name free, so another place that sets the same name could win.
const couldWin = (one: One, all: readonly One[]): boolean =>
  one.answer !== 'use' &&
  one.found.from !== 'environment' &&
  all.some(({ answer, found }) => answer === 'use' && found.name === one.found.name);

// Holds all that was found against what the person said, one answer for each name and place.
export const signInAnswers = (
  log: LogStore,
  box: string,
  others: SignInFound['others'],
): Agreement => {
  const all = others.map((found): One => {
    const told = foundSignIn.describe(found);
    return { found, told, answer: answerTo(log, box, told) };
  });
  const used = all.filter(({ answer }) => answer === 'use');
  const paying = used.filter(({ found }) => isPaying(found));
  // At most one can pay, so with two the person has to choose again.
  const isTooMany = paying.length > 1;
  const ask = all.filter(
    (one) => one.answer === undefined || couldWin(one, all) || (isTooMany && paying.includes(one)),
  );
  const pays = paying.map(({ found }) => found).find((one) => isPaying(one));
  const payer =
    paying[0] ?? used.find(({ found }) => found.kind === 'headers' && found.carriesSignIn);
  return {
    ask: ask.map(({ told }) => told),
    agreed: {
      ...(pays && { pays }),
      beside: used.map(({ found }) => found).filter((one) => isRouting(one)),
    },
    ...(payer && { payer: payer.told }),
  };
};
