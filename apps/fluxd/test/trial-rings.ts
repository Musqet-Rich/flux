import type { KnownEntry } from '@flux/protocol';

import { ofKind } from './entries-in.ts';
import type { Tried } from './trial-ways.ts';

const minute = 60_000;

// It rings about a manager that gets nothing, and names whose report waits. That it does is not asked for here,
// only that it does not do so twice for the same.
const isOfStuck = /^It needs an answer, and (?:the Director|its Lead) is /u;

const directorAt = (entries: readonly KnownEntry[], time: number): unknown =>
  ofKind(entries, 'setting').findLast((one) => one.body.name === 'director' && one.time <= time)
    ?.body.value;

const isAway = (entries: readonly KnownEntry[], session: string, time: number): boolean => {
  const its = entries.filter((one) => one.session === session && one.time <= time);
  const place = ofKind(its, 'session.mark').findLast(({ body }) => body.name === 'place')?.body;
  return (
    ofKind(its, 'session.deleted').at(-1)?.body.deleted === true ||
    JSON.stringify(place?.value ?? null).includes('"settled"')
  );
};

// Who above it could answer, if anybody.
const managerAt = ({ entries, team }: Tried, session: string, time: number): string | undefined => {
  const lead = [...team.members].find(([, its]) => its.includes(session))?.[0];
  if (lead !== undefined) return isAway(entries, lead, time) ? undefined : lead;
  const director = directorAt(entries, time);
  return team.members.has(session) && typeof director === 'string' ? director : undefined;
};

const wrongly = (tried: Tried): string[] =>
  tried.rings.flatMap(({ at, notice: { session = '', text } }) => {
    if (isOfStuck.test(text)) return [];
    // It is judged up to a minute before it rings, and who is above it may change in between.
    const changes = tried.entries.filter(
      ({ kind, time }) =>
        time > at - minute &&
        time < at &&
        ['setting', 'session.mark', 'session.deleted'].includes(kind),
    );
    const above = [at, at - minute, ...changes.map(({ time }) => time)].map((time) =>
      managerAt(tried, session, time),
    );
    return above.every((one) => one !== undefined)
      ? [`the phone rings for ${session}, which has a manager: ${text}`]
      : [];
  });

// About a stuck manager it rings again once that one was given something, and is stuck over the same again.
const isStuckAnew = ({ entries, team }: Tried, from: number, to: number): boolean => {
  const managers = new Set([...team.directors, ...team.members.keys()]);
  const between = entries.filter(({ time }) => time >= from && time <= to);
  return (
    ofKind(between, 'queue').some(
      ({ session = '', body }) =>
        managers.has(session) && body.status === 'given' && body.onlyToKnow !== true,
    ) || ofKind(between, 'setting').some(({ body }) => body.name === 'director')
  );
};

// The same thing rings once, but for one that a kill may have cut off on its way.
const again = (tried: Tried): string[] =>
  [...Map.groupBy(tried.rings, ({ notice }) => `${notice.tag} ${notice.text}`)].flatMap(
    ([tag, its]) => {
      const more = its.slice(1).filter(({ at, notice }, before) => {
        const last = its[before]?.at ?? at;
        return !isOfStuck.test(notice.text) || !isStuckAnew(tried, last, at);
      });
      return more.length === 0
        ? []
        : [`the phone rings ${String(more.length + 1)} times for ${tag}`];
    },
  );

// Whoever has nobody above that could answer rings when it needs somebody, unless that is over soon.
const missing = ({ entries, team, rings, asleep }: Tried): string[] => {
  const states = ofKind(entries, 'session.state').filter(({ session = '' }) =>
    team.directors.includes(session),
  );
  return states.flatMap((one, at) => {
    const { session = '', body, time } = one;
    if (body.run !== 'needs_you') return [];
    const before = states.slice(0, at).findLast((its) => its.session === session)?.body;
    if (before?.run === body.run && before.why === body.why) return [];
    const end = states.slice(at + 1).find((its) => {
      return its.session === session && (its.body.run !== body.run || its.body.why !== body.why);
    })?.time;
    const isShort = end === undefined || end - time < 12 * minute;
    const slept = asleep.some(({ from, to }) => from <= time + 12 * minute && to >= time);
    const isTold = rings.some(({ at: rung, notice }) => {
      return notice.session === session && rung >= time && rung <= (end ?? Infinity) + minute;
    });
    return isShort || slept || isTold
      ? []
      : [`the phone never rings for ${session}, which needs somebody (${String(body.why)})`];
  });
};

// When the phone rings, and for whom (6-director, 3.7).
export const trialRings = (tried: Tried): string[] => [
  ...wrongly(tried),
  ...again(tried),
  ...missing(tried),
];
