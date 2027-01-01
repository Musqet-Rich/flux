import type { Requests, SettingSort } from '@flux/protocol';
import { carryOver, isBlank, settings } from '@flux/protocol';
import { isDeepStrictEqual } from 'node:util';

import type { LogStore } from '../log/log-store.ts';
import { titleGiven } from '../session/title-given.ts';
import { team } from '../team/team.ts';
import { whyNotChanged } from '../team/why-not-changed.ts';

type Change = Requests['value.set']['params'];

export type ChangeVerdict =
  // What to write.
  | { readonly body: Change['body'] }
  // The same request came before, and this is what it wrote. Nothing is to be written.
  | { readonly stamp: number }
  // `text`: why, for the person who asked.
  | { readonly refused: 'not_allowed'; readonly text?: string }
  | { readonly refused: 'not_found' }
  // The one in force is not the one they saw.
  | { readonly refused: 'newer'; readonly entry: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isKnownSubscription = (log: LogStore, account: unknown): boolean =>
  log.values('account').some(({ body }) => body.id === account && body.type === 'subscription');

// All that an agent may set. A value that is not here is for a person only.
const forDirector: ReadonlySet<SettingSort | undefined> = new Set<SettingSort>(['current', 'next']);

const isDirector = (log: LogStore, by: string): boolean => {
  const director = team.director(log);
  return director !== undefined && by === `session:${director.session}`;
};

// The Director picks which account a box uses, between subscriptions (5-accounts, 2; 6-director,
// 2). It may also pick none, as that never leads to an account that costs money for each turn.
const mayAgent = (log: LogStore, { kind, body }: Change, by: string): boolean => {
  const { name, value } = body;
  if (kind !== 'setting' || typeof name !== 'string') return false;
  if (!forDirector.has(settings.readName(name)?.sort) || !isDirector(log, by)) return false;
  return value === null || isKnownSubscription(log, value);
};

const fieldOf = (body: unknown, name: string): unknown => (isRecord(body) ? body[name] : undefined);

// What sets two values of one of these kinds apart. A session is deleted or not, and has no more
// than one of that kind.
const nameOf = (kind: Change['kind'], body: unknown): unknown =>
  fieldOf(body, kind === 'account' ? 'id' : 'name');

// The time of a place in the inbox is by the clock of this box, whatever the app says
// (4-session-life, 2.3). So is who put it there: with an app that is the operator, also if the manager
// did it before. `before`: the one in force.
const placeFilledIn = ({ kind, body }: Change, at: unknown, before: unknown): Change['body'] => {
  const { name, value } = body;
  if (kind !== 'session.mark' || name !== 'place' || !isRecord(value)) return body;
  const isNamed = [value, fieldOf(before, 'value')].some(
    (one) => (fieldOf(one, 'by') ?? null) !== null,
  );
  return { ...body, value: { ...value, at, ...(isNamed && { by: null }) } };
};

// A title from an app is the operator's: one line like one from an agent, without spaces around it.
const titleIn = ({ kind, body: { name, value } }: Change): string | undefined =>
  kind === 'session.mark' && name === 'title' && typeof value === 'string'
    ? titleGiven(value).trim()
    : undefined;

const filledIn = (change: Change, at: unknown, before: unknown): Change['body'] => {
  const title = titleIn(change);
  return title === undefined
    ? placeFilledIn(change, at, before)
    : { ...change.body, value: title, by: null };
};

// Why this is no change that makes sense, in words for the person.
const whyNot = (log: LogStore, change: Change): string | undefined => {
  const title = titleIn(change);
  if (title !== undefined && isBlank(title)) return 'A session needs a name.';
  return whyNotChanged(log, change);
};

// What this box makes of a change somebody asks for with `value.set`, before it is written. `by`:
// who asks, as in a command. A value that is newer than the one they saw stands (2-messages-versions,
// 3.3).
export const changeValue = (
  { log, now }: { readonly log: LogStore; readonly now: () => number },
  change: Change,
  by: string,
): ChangeVerdict => {
  if (!by.startsWith('app:') && !mayAgent(log, change, by)) return { refused: 'not_allowed' };
  const { kind, session, body, stamp } = change;
  if (session !== undefined && log.values('session.created', session).length === 0) {
    return { refused: 'not_found' };
  }
  const force = log
    .values(kind, session)
    .find((one) => nameOf(kind, one.body) === nameOf(kind, body));
  if (force === undefined || force.stamp === stamp) {
    const text = whyNot(log, change);
    return text === undefined
      ? { body: filledIn(change, now(), force?.body) }
      : { refused: 'not_allowed', text };
  }
  const at = fieldOf(fieldOf(force.body, 'value'), 'at');
  const wanted = carryOver.intoChanged(force.body, filledIn(change, at, force.body));
  const isRepeat = force.stamp > (stamp ?? -1) && isDeepStrictEqual(wanted, force.body);
  return isRepeat ? { stamp: force.stamp } : { refused: 'newer', entry: force.text };
};
