import type { KnownEntry } from '@flux/protocol';

import { ofKind } from './entries-in.ts';
import { awakeBefore } from './trial-awake.ts';
import { trialHeld } from './trial-held.ts';
import type { Tried } from './trial-ways.ts';

const minute = 60_000;
// A longer pause between two wakes, and the longest time between two looks of the trial. Then the row.
const longest = 12 * minute;

type Report = Extract<KnownEntry, { kind: 'report' }>;

const isNeed = ({ body: { kind, needs } }: Report): boolean =>
  kind === 'question' || kind === 'blocked' || kind === 'stopped' || needs !== 'none';

const isSettled = (value: unknown): boolean => JSON.stringify(value ?? null).includes('"settled"');

interface Needing {
  readonly since: number;
  readonly turn: string | undefined;
  readonly why: string;
  // It only went on with what it was at, so whoever was told before knows of it.
  readonly isOfBefore: boolean;
}

// Of each session the messages that wait for it.
const learnWaiting = (waits: Map<string, Set<string>>, one: KnownEntry): void => {
  if (one.kind !== 'queue' || one.body.onlyToKnow === true) return;
  const { session = '', body } = one;
  const its = waits.get(session) ?? new Set<string>();
  waits.set(session, its);
  if (body.status === 'waiting') its.add(body.id);
  else its.delete(body.id);
};

// Who of a team comes to need somebody says so in a report, written in the same go. Not if it goes on by
// itself at once, as with a message that waits. While an update holds that one up it is enough that it waits:
// `trial-stands.ts` asks that it begins after that.
const untold = ({ entries, team }: Tried): string[] => {
  const [away, needing] = [new Set<string>(), new Map<string, Needing>()];
  const reports = ofKind(entries, 'report').filter((one) => isNeed(one));
  const ends = ofKind(entries, 'turn.ended').filter(({ body }) => body.how === 'finished');
  const isTold = (session: string, { since, turn, isOfBefore }: Needing): boolean => {
    // Three that fail alike are told once, until a turn finishes.
    const finished = ends.findLast((one) => one.session === session && one.time <= since)?.time;
    return reports.some(
      (one) =>
        one.session === session &&
        one.time <= since &&
        (one.time === since ||
          one.body.turn === turn ||
          (isOfBefore && one.time >= (finished ?? 0))),
    );
  };
  let isHeld = false;
  const waits = new Map<string, Set<string>>();
  return entries.flatMap((one) => {
    const { session = '', time } = one;
    const wrong = [...needing].flatMap(([of, its]) => {
      if (its.since === time) return [];
      needing.delete(of);
      if (isHeld && (waits.get(of)?.size ?? 0) > 0) return [];
      return isTold(of, its) ? [] : [`${of} needs somebody, and nobody is told (${its.why})`];
    });
    if (one.kind === 'box.update') isHeld = trialHeld.isHolding(one.body);
    learnWaiting(waits, one);
    if (one.kind === 'session.deleted' && one.body.deleted) away.add(session);
    if (one.kind === 'session.deleted' && !one.body.deleted) away.delete(session);
    if (one.kind === 'session.mark' && isSettled(one.body.value)) away.add(session);
    if (one.kind === 'session.mark' && !isSettled(one.body.value)) away.delete(session);
    if (one.kind !== 'session.state') return wrong;
    const { run, since, why, turn } = one.body;
    if (run !== 'needs_you') needing.delete(session);
    // Only when it comes to that, and not at each entry afterwards.
    else if (since === time && !team.directors.includes(session) && !away.has(session))
      needing.set(session, {
        since: time,
        turn: turn?.id,
        why: String(why),
        isOfBefore: turn?.openedBy === 'carry_on',
      });
    return wrong;
  });
};

interface Manager {
  isFree: boolean;
  isStopped: boolean;
  // Something in its queue goes first, or is held.
  readonly queue: Set<string>;
  // The reports that would wake it, and of whom each is.
  readonly causes: Map<string, string>;
  waited: number;
}

const born = (): Manager => ({
  isFree: true,
  isStopped: false,
  queue: new Set(),
  causes: new Map(),
  waited: 0,
});

// Of whom each report that needs somebody is. One that only informs may wait, also if a wake that named it failed.
const needsIn = (entries: readonly KnownEntry[]): ReadonlyMap<string, string> =>
  new Map(
    ofKind(entries, 'report').flatMap((one) =>
      isNeed(one) ? [[one.body.id, one.session ?? ''] as const] : [],
    ),
  );

const isStoppedAfter = (command: string, before: boolean): boolean =>
  command === 'session.stop' || (before && command !== 'session.continue');

// The commands that came to nothing: such a Stop stops nobody.
const refusedIn = (entries: readonly KnownEntry[]): ReadonlySet<string> =>
  new Set(
    ofKind(entries, 'command.result').flatMap(({ body }) =>
      body.state === 'refused' ? [body.id] : [],
    ),
  );

const isStopByOperator = (one: KnownEntry): one is Extract<KnownEntry, { kind: 'command' }> =>
  one.kind === 'command' && one.body.name === 'session.stop' && !one.body.by.startsWith('session:');

// It goes on because somebody wants it to.
const isWord = (one: KnownEntry): boolean =>
  one.kind === 'command'
    ? one.body.name === 'session.continue'
    : one.kind === 'queue' &&
      one.body.status === 'given' &&
      one.body.from !== 'flux' &&
      one.body.onlyToKnow !== true;

interface Silent {
  readonly learn: (one: KnownEntry, session: string) => void;
  readonly has: (session: string) => boolean;
}

// Whose reports wake nobody: a deleted one until it is brought back, and one that the operator stopped until
// somebody has it go on (6-director, 3.3).
const silentOnes = (refused: ReadonlySet<string>): Silent => {
  const [deleted, stopped] = [new Set<string>(), new Set<string>()];
  return {
    learn: (one, session) => {
      if (one.kind === 'session.deleted' && one.body.deleted) deleted.add(session);
      if (one.kind === 'session.deleted' && !one.body.deleted) deleted.delete(session);
      if (isStopByOperator(one) && !refused.has(one.body.id)) stopped.add(session);
      if (isWord(one)) stopped.delete(session);
    },
    has: (session) => deleted.has(session) || stopped.has(session),
  };
};

// A Lead that is free is woken soon for what a Builder of it reports.
const unwoken = (tried: Tried): string[] => {
  const { entries, team } = tried;
  // Nobody is woken while an update waits.
  const asleep = tried.asleep.concat(trialHeld.spans(entries));
  const passed = awakeBefore({ entries, asleep });
  const leads = new Map([...team.members.keys()].map((one) => [one, born()] as const));
  const leadOf = new Map(
    [...team.members].flatMap(([lead, its]) => its.map((one) => [one, leads.get(lead)] as const)),
  );
  const needs = needsIn(entries);
  const refused = refusedIn(entries);
  const silent = silentOnes(refused);
  const learn = (one: KnownEntry): void => {
    const session = (one.kind === 'command' ? one.body.to : one.session) ?? '';
    if (one.kind === 'report' && isNeed(one) && one.body.code !== 'stopped')
      leadOf.get(session)?.causes.set(one.body.id, session);
    silent.learn(one, session);
    const lead = leads.get(session);
    if (lead === undefined) return;
    if (one.kind === 'command' && !refused.has(one.body.id))
      lead.isStopped = isStoppedAfter(one.body.name, lead.isStopped);
    if (one.kind === 'session.state') {
      const { doing, run, why } = one.body;
      lead.isFree = doing === 'none' && (run === 'finished' || why === 'question');
    }
    if (one.kind !== 'queue' || one.body.onlyToKnow === true) return;
    const { id, status, reports, from } = one.body;
    // What it is only to know lets it rest, and so does an order that came to nothing.
    if (status === 'given' && from !== 'flux') lead.isStopped = false;
    if (status === 'waiting' || status === 'held') lead.queue.add(id);
    else lead.queue.delete(id);
    for (const { id: of } of reports ?? [])
      if (status === 'given') lead.causes.delete(of);
      else if (needs.has(of)) lead.causes.set(of, needs.get(of) ?? '');
  };
  return entries.flatMap((one, at) => {
    const wrong = [...leads].flatMap(([session, lead]) => {
      const { isFree, isStopped, queue, causes, waited } = lead;
      const open = [...causes].flatMap(([id, of]) => (silent.has(of) ? [] : [id]));
      const isDue = isFree && !isStopped && queue.size === 0 && open.length > 0;
      lead.waited = isDue ? waited + (passed[at] ?? 0) : 0;
      return waited <= longest && lead.waited > longest
        ? [`${session} is free and not woken for ${open.join(', ')}`]
        : [];
    });
    learn(one);
    return wrong;
  });
};

// Whoever needs somebody is heard, and by its manager soon.
export const trialNeeds = (tried: Tried): string[] => [...untold(tried), ...unwoken(tried)];
