import type { KnownEntry } from '@flux/protocol';

import { ofKind } from './entries-in.ts';
import type { TrialCount, TrialCounts } from './trial-count.ts';
import { isWake, type Tried, waysOf } from './trial-ways.ts';

interface Seen extends Tried {
  readonly known: ReadonlySet<string>;
  // Those that an agent read.
  readonly wakes: ReadonlySet<string>;
}

interface Kind {
  readonly name: string;
  readonly is: (entry: KnownEntry) => boolean;
  readonly didWork: (entry: KnownEntry, after: readonly KnownEntry[], seen: Seen) => boolean;
}

// Nothing if it says nothing of that.
const directorIn = (one: KnownEntry): unknown =>
  one.kind === 'setting' && one.body.name === 'director' ? one.body.value : undefined;

// Until somebody else is Director.
const during = (after: readonly KnownEntry[]): readonly KnownEntry[] => {
  const end = after.findIndex((one) => directorIn(one) !== undefined);
  return end === -1 ? after : after.slice(0, end);
};

// It has read something that it was given from then on.
const readsLater: Kind['didWork'] = ({ session }, after, { known }) =>
  ofKind(after, 'queue').some((one) => one.session === session && known.has(one.body.id));

const settledBy = (one: KnownEntry): string | undefined => {
  if (one.kind !== 'session.mark' || one.body.name !== 'place') return undefined;
  return one.body.value?.place === 'settled' ? (one.body.value.by ?? 'the operator') : undefined;
};

const endedOut = (one: KnownEntry, reason: string): boolean =>
  one.kind === 'turn.ended' && one.body.how === 'out' && one.body.reason === reason;

const kinds: readonly Kind[] = [
  {
    name: 'another Director',
    is: (one) => typeof directorIn(one) === 'string',
    didWork: (one, after, { wakes }) =>
      ofKind(during(after), 'queue').some(
        ({ session, body }) => session === directorIn(one) && wakes.has(body.id),
      ),
  },
  {
    name: 'no Director',
    is: (one) => directorIn(one) === null,
    didWork: (_, after, { team }) =>
      ofKind(during(after), 'report').some(({ session = '' }) => team.members.has(session)),
  },
  {
    name: 'settled by the operator',
    is: (one) => settledBy(one) === 'the operator',
    didWork: readsLater,
  },
  {
    name: 'deleted and brought back',
    is: (one) => one.kind === 'session.deleted' && !one.body.deleted,
    didWork: readsLater,
  },
  {
    name: 'a turn of its own',
    is: (one) =>
      one.kind === 'turn.ended' && one.body.how === 'finished' && one.body.read.length === 0,
    didWork: () => true,
  },
  {
    name: 'a turn that ended at a limit',
    is: (one) => endedOut(one, 'limit'),
    didWork: readsLater,
  },
  {
    name: 'a turn that got no answer from the service',
    is: (one) => endedOut(one, 'service'),
    didWork: readsLater,
  },
  {
    name: 'a turn that a kill cut',
    is: (one) => one.kind === 'note' && one.body.text.startsWith('fluxd was ended during'),
    didWork: readsLater,
  },
  {
    name: 'a turn that an update cut',
    is: (one) => one.kind === 'note' && one.body.text.startsWith('fluxd was updated during'),
    didWork: readsLater,
  },
  {
    name: 'an absence that the operator is asked about',
    is: (one) => one.kind === 'session.state' && one.body.why === 'away',
    didWork: readsLater,
  },
];

const lostWork = ({ lost, read, texts }: Tried): TrialCount => {
  const isTold = (title: string): boolean =>
    read.some((id) => new RegExp(String.raw`\b${title}\b`, 'u').test(texts.get(id) ?? ''));
  const worked = [...lost].filter((title) => isTold(title)).length;
  return { tried: lost.size, accepted: lost.size, worked };
};

// What worked are the messages about one, and an agent may get one more of them than it knows that it waits for:
// a turn that was cut before its agent had the answer to that waits all the same.
const waited = ({ waits, read, texts }: Tried): TrialCount => {
  const told = read.filter((id) =>
    /about the pull request \S+ that you/u.test(texts.get(id) ?? ''),
  );
  return { tried: waits.length, accepted: waits.length, worked: told.length };
};

// What is no command of anybody, by the log and by what the agents have.
export const trialEvents = (tried: Tried, first: number): TrialCounts => {
  const { entries } = tried;
  const known = new Set(tried.read);
  const read = waysOf(tried).filter((way) => isWake(way) && known.has(way.id));
  const seen = { ...tried, known, wakes: new Set(read.map(({ id }) => id)) };
  const counts = kinds.map(({ name, is, didWork }) => {
    const all = entries.slice(0, first).flatMap((one, at) => (is(one) ? [{ one, at }] : []));
    const worked = all.filter(({ one, at }) => didWork(one, entries.slice(at + 1), seen)).length;
    return [name, { tried: all.length, accepted: all.length, worked }] as const;
  });
  return new Map([
    ...counts,
    ['work that went with its process', lostWork(tried)],
    ['a wait for a pull request', waited(tried)],
  ]);
};
