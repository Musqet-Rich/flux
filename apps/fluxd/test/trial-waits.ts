import type { KnownEntry } from '@flux/protocol';

import { ofKind } from './entries-in.ts';
import type { Tried } from './trial-ways.ts';

const minute = 60_000;
const longest = 120 * minute;
// GitHub may give no answer for a while, and is asked again after half an hour at the latest. Then two looks.
const spare = 40 * minute;

// What a message says of a pull request, and how GitHub has to have shown it once for that.
const meanings: readonly (readonly [string, string])[] = [
  ['It was merged.', 'merged'],
  ['It was closed without a merge.', 'closed'],
  ['A review asks for changes. Read it', 'changes'],
  ['cannot be merged as it is.', 'conflicts'],
  ['not all of them passed.', 'failed'],
  ['Its checks have passed:', 'passed'],
  ['No check of it ran,', 'untested'],
  ['Flux cannot look at it any more:', 'no answer'],
];

interface Wait {
  readonly session: string;
  readonly since: number;
  // When it was over, if it is.
  end?: number;
  // It was asked for again before it was over, as by a turn that was cut and is done once more.
  isRenewed?: boolean;
}

const waitsIn = (entries: readonly KnownEntry[], id: string): Wait[] => {
  const waits: Wait[] = [];
  for (const { session = '', body, time } of ofKind(entries, 'session.state')) {
    const one = body.pullRequests?.find((its) => its.id === id);
    const last = waits.at(-1);
    if (one === undefined) continue;
    const since = one.waits ? (one.wait?.since ?? undefined) : undefined;
    if (last !== undefined && last.end === undefined && since !== last.since) {
      last.end = time;
      last.isRenewed = since !== undefined;
    }
    if (since !== undefined && since !== last?.since) waits.push({ session, since });
  }
  return waits;
};

// Whether nobody was to hear of it: the session was put away, before or since, or its context was cleared.
const isLeft = (
  entries: readonly KnownEntry[],
  { session, since, end = Infinity }: Wait,
): boolean => {
  const its = entries.filter((one) => one.session === session);
  const before = its.filter(({ time }) => time < since);
  const place = ofKind(before, 'session.mark').findLast(({ body }) => body.name === 'place');
  return [
    ...(place === undefined ? [] : [place]),
    ...its.filter(({ time }) => time >= since && time <= end),
  ].some(
    (one) =>
      (one.kind === 'session.deleted' && one.body.deleted) ||
      (one.kind === 'session.mark' &&
        one.body.name === 'place' &&
        one.body.value?.place === 'settled') ||
      (one.kind === 'note' && one.body.text.includes('is left out')),
  );
};

const sleptIn = (asleep: Tried['asleep'], from: number, to: number): number =>
  asleep.reduce(
    (sum, one) => sum + Math.max(0, Math.min(to, one.to) - Math.max(from, one.from)),
    0,
  );

const late = ({ asleep }: Tried, id: string, { since, end }: Wait): string[] => {
  if (end === undefined) return [`the wait for ${id} never ends`];
  const awake = end - since - sleptIn(asleep, since, end);
  return awake <= longest + spare
    ? []
    : [`the wait for ${id} lasted ${String(Math.round(awake / minute))} minutes`];
};

const wrongOf = (tried: Tried, id: string, asked: number): string[] => {
  const { entries, read, texts, said } = tried;
  const heard = read
    .map((one) => texts.get(one) ?? '')
    .filter((text) => text.includes(`about the pull request ${id} that you`));
  const all = waitsIn(entries, id);
  const mayMiss = all.some((one) => isLeft(entries, one));
  // One whose turn was cut before it had the answer waits all the same.
  const renewed = all.filter((one) => one.isRenewed === true).length;
  const isRight = heard.length <= all.length && (heard.length >= asked - renewed || mayMiss);
  const count = `${id} was waited for ${String(asked)} times and told ${String(heard.length)}`;
  const untrue = meanings
    .filter(([, shown]) => said.get(id)?.has(shown) !== true)
    .map(([words]) => words)
    .filter((words) => heard.some((text) => text.includes(words)));
  return [
    ...(isRight ? [] : [count]),
    ...untrue.map((words) => `an agent is told of ${id} "${words}", which GitHub never said`),
    ...all.flatMap((one) => late(tried, id, one)),
  ];
};

// An agent that was told that it waits for a pull request is told once what became of it, by a message that
// it read, that says what GitHub had shown, and not long after 2 hours at the latest.
export const trialWaits = (tried: Tried): string[] =>
  [...Map.groupBy(tried.waits, (id) => id)].flatMap(([id, { length }]) =>
    wrongOf(tried, id, length),
  );
