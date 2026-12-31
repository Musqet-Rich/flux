import type { Command, KnownEntry } from '@flux/protocol';

import { ofKind } from './entries-in.ts';
import type { TrialCounts } from './trial-count.ts';
import type { Tried } from './trial-ways.ts';

type Result = Extract<KnownEntry, { kind: 'command.result' }>['body'];

interface Seen extends Tried {
  readonly known: ReadonlySet<string>;
}

interface One {
  readonly body: Command;
  readonly result: Result | undefined;
  // What came after it, of its own session.
  readonly after: readonly KnownEntry[];
  // Of that only what came in the same minute.
  readonly soon: readonly KnownEntry[];
}

interface Kind {
  readonly name: string;
  readonly is: (body: Command) => boolean;
  // Left out: its result is `done`.
  readonly isTaken?: (one: One) => boolean;
  readonly didWork: (one: One, seen: Seen) => boolean;
}

const fieldOf = (from: unknown, name: string): unknown =>
  new Map(Object.entries(from ?? {})).get(name);

const isBy = ({ by }: Command, who: 'app' | 'session'): boolean => by.startsWith(`${who}:`);
const isSend = (body: Command, who: 'app' | 'session'): boolean =>
  body.name === 'session.send' && isBy(body, who);
const has = ({ args }: Command, name: string, value: unknown): boolean =>
  fieldOf(args, name) === value;

const isDone = ({ result }: One): boolean => result?.state === 'done';
const wasRead = ({ body }: One, { known }: Seen): boolean => known.has(body.id);

// Its words stand in something that an agent has.
const isKnown = ({ body }: One, { read, texts }: Seen): boolean => {
  const words = String(fieldOf(fieldOf(body.args, 'message'), 'text'));
  return read.some((id) => new RegExp(String.raw`${words}(?!\d)`, 'u').test(texts.get(id) ?? ''));
};

const hasNote =
  (start: string): Kind['didWork'] =>
  ({ soon }) =>
    ofKind(soon, 'note').some(({ body }) => body.text.startsWith(start));

const isStopped: Kind['didWork'] = ({ body, after }) =>
  ofKind(after, 'turn.ended').some(
    (one) => one.body.how === 'stopped' && has(body, 'turn', one.body.turn),
  );

const becomes =
  (place: string): Kind['didWork'] =>
  ({ soon }) =>
    ofKind(soon, 'session.mark').some(({ body }) => fieldOf(body.value, 'place') === place);

// The manager that gave it has read that it came to nothing.
const isTold: Kind['didWork'] = ({ body }, { entries, known }) =>
  ofKind(entries, 'queue').some(
    (one) => known.has(one.body.id) && (one.body.orders ?? []).some(({ id }) => id === body.id),
  );

const kinds: readonly Kind[] = [
  {
    name: 'a word in the queue',
    is: (one) => isSend(one, 'app') && has(one, 'mode', 'queue'),
    didWork: wasRead,
  },
  {
    name: 'a word that steers',
    is: (one) => isSend(one, 'app') && has(one, 'mode', 'steer'),
    didWork: wasRead,
  },
  { name: 'an order', is: (one) => isSend(one, 'session'), didWork: isKnown },
  {
    name: 'an order to several',
    is: (one) => isSend(one, 'session') && fieldOf(one.args, 'sentTo') !== undefined,
    didWork: isKnown,
  },
  {
    name: 'an order only to be known',
    is: (one) => isSend(one, 'session') && has(one, 'onlyToKnow', true),
    didWork: isKnown,
  },
  {
    name: 'an order that clears the context',
    is: (one) => isSend(one, 'session') && has(one, 'fresh', true),
    didWork: (one, seen) => fieldOf(one.result?.answer, 'cleared') === true && wasRead(one, seen),
  },
  {
    name: 'an order taken back',
    is: ({ name }) => name === 'cancel',
    didWork: ({ body, result }, { known }) =>
      fieldOf(result?.answer, 'inTime') === true &&
      !known.has(String(fieldOf(body.args, 'command'))),
  },
  {
    name: 'an order that comes to nothing',
    is: (one) => one.name === 'session.stop' && has(one, 'turn', 'gone'),
    isTaken: ({ result }) => result?.state === 'refused',
    didWork: isTold,
  },
  {
    name: 'a Stop by the operator',
    is: (one) => one.name === 'session.stop' && isBy(one, 'app'),
    didWork: isStopped,
  },
  {
    name: 'a Stop by the Director',
    is: (one) => one.name === 'session.stop' && isBy(one, 'session') && !has(one, 'turn', 'gone'),
    didWork: isStopped,
  },
  {
    name: '"Go on"',
    is: ({ name }) => name === 'session.continue',
    didWork: ({ after }, { known }) =>
      ofKind(after, 'queue').some(({ body }) => known.has(body.id)),
  },
  {
    name: 'clearing',
    is: ({ name }) => name === 'session.clear',
    didWork: hasNote('The context was cleared'),
  },
  {
    name: 'compacting',
    is: ({ name }) => name === 'session.compact',
    didWork: hasNote('The context was compacted'),
  },
  {
    name: 'closing',
    is: (one) => one.name === 'session.update' && has(one, 'closed', true),
    didWork: becomes('settled'),
  },
  {
    name: 'opening again',
    is: (one) => one.name === 'session.update' && has(one, 'closed', false),
    didWork: becomes('normal'),
  },
];

// What became of each kind of command, by the log and by what the agents have.
export const trialCommands = (tried: Tried, first: number): TrialCounts => {
  const { entries, read } = tried;
  const seen = { ...tried, known: new Set(read) };
  const results = new Map(ofKind(entries, 'command.result').map(({ body }) => [body.id, body]));
  const all = entries.slice(0, first).flatMap((entry, at) => {
    if (entry.kind !== 'command') return [];
    const { body, time } = entry;
    const after = entries.slice(at + 1).filter(({ session }) => session === body.to);
    const soon = after.filter((one) => one.time - time < 60_000);
    return [{ body, result: results.get(body.id), after, soon }];
  });
  return new Map(
    kinds.map(({ name, is, isTaken = isDone, didWork }) => {
      const its = all.filter(({ body }) => is(body));
      const taken = its.filter((one) => isTaken(one));
      const worked = taken.filter((one) => didWork(one, seen)).length;
      return [name, { tried: its.length, accepted: taken.length, worked }] as const;
    }),
  );
};
