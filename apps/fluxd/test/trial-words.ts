import type { Command } from '@flux/protocol';

import { ofKind } from './entries-in.ts';
import { isGiven, type Tried, type Way } from './trial-ways.ts';

const fieldIn = (args: unknown, name: string): unknown =>
  new Map(Object.entries(args ?? {})).get(name);

type Sent = Pick<Command, 'id' | 'to' | 'args'>;

const twice = (ids: readonly string[]): string[] => [
  ...new Set(ids.filter((id, at) => ids.indexOf(id) !== at)),
];

const onlyToKnow = (args: unknown): boolean => fieldIn(args, 'onlyToKnow') === true;

const mayRefuse = (args: unknown, code: unknown): boolean =>
  code === 'expired' ||
  code === 'cancelled' ||
  code === 'deleted' ||
  fieldIn(args, 'fresh') === true;

// The orders of which their manager was told that it took them back in time.
const takenBackIn = (entries: Tried['entries']): Set<string> => {
  const inTime = new Set(
    ofKind(entries, 'command.result')
      .filter(({ body }) => JSON.stringify(body.answer ?? null) === '{"inTime":true}')
      .map(({ body }) => body.id),
  );
  return new Set(
    ofKind(entries, 'command').flatMap(({ body: { id, name, args } }) =>
      name === 'cancel' && inTime.has(id) ? [String(fieldIn(args, 'command'))] : [],
    ),
  );
};

// Which messages a session was sent, and whether its agent read them. One that is only to be known stands in
// front of another message, so it was read with that one.
const readingOf = ({ read, texts }: Tried, ways: readonly Way[]): ((sent: Sent) => boolean) => {
  const known = new Set(read);
  const all = Map.groupBy(
    ways.filter(({ id }) => known.has(id)),
    ({ session }) => session,
  );
  return ({ id, to, args }) => {
    if (!onlyToKnow(args)) return known.has(id);
    const words = String(fieldIn(fieldIn(args, 'message'), 'text'));
    const isIn = new RegExp(String.raw`${words}(?!\d)`, 'u');
    return (all.get(to) ?? []).some((way) => isIn.test(texts.get(way.id) ?? ''));
  };
};

// Every order and every word of the operator came to its agent, or ran out before, and none came twice. What
// was refused or taken back in time never did.
export const trialWords = (tried: Tried, ways: readonly Way[]): string[] => {
  const { entries, read, texts } = tried;
  const results = new Map(
    ofKind(entries, 'command.result')
      .filter(({ body }) => body.state !== 'started')
      .map(({ body }) => [body.id, body] as const),
  );
  const sent = ofKind(entries, 'command')
    .map(({ body }) => body)
    .filter(({ name }) => name === 'session.send');
  const given = new Set(ways.filter((way) => isGiven(way)).map(({ id }) => id));
  const takenBack = takenBackIn(entries);
  const isRead = readingOf(tried, ways);
  const mayMiss = ({ id, args }: Sent): boolean => {
    const { state, code } = results.get(id) ?? {};
    // It ran out while fluxd was gone, and whoever sent it is told so. Or its context could not be cleared.
    const isRefused = state === 'refused' && mayRefuse(args, code);
    // What is only to be known may never come, if nobody writes for a day.
    return isRefused || takenBack.has(id) || (onlyToKnow(args) && !given.has(id));
  };
  return [
    ...twice(read).map((id) => `${id} was read twice`),
    ...sent.flatMap((one) => {
      const { state, code } = results.get(one.id) ?? {};
      if (mayMiss(one))
        return isRead(one) ? [`${one.id} was read, and it was refused or taken back`] : [];
      if (state !== 'done') return [`${one.id} came to ${String(state)}, ${String(code)}`];
      if (!given.has(one.id) || !isRead(one)) return [`${one.id} was not read`];
      const words = String(fieldIn(fieldIn(one.args, 'message'), 'text'));
      const isWhole = onlyToKnow(one.args) || texts.get(one.id)?.includes(words) === true;
      return isWhole ? [] : [`${one.id} was read without its words`];
    }),
  ];
};
