import type { EntryBodies, EntryKind, QueueItem, Report, TurnHow } from '@flux/protocol';

// Something that is written in the log of a session before what it begins with.
export type Step = { [K in EntryKind]: { kind: K; body: EntryBodies[K] } }[EntryKind];

type Item = Pick<QueueItem, 'from'> &
  Partial<Pick<QueueItem, 'what' | 'onlyToKnow' | 'reports' | 'orders'>>;

// A message as the agent was given it, with what the queue says of it.
const given = (id: string, turn: string, text: string, item: Item): Step[] => [
  { kind: 'queue', body: { id, turn, mode: 'queue', status: 'given', message: null, ...item } },
  { kind: 'msg.user', body: { id, turn, from: item.from, text } },
];

const said = (turn: string, text: string): Step => ({ kind: 'msg.agent', body: { turn, text } });

const reported = (report: Report): Step => ({ kind: 'report', body: report });

const ended = (turn: string, read: string[], how: TurnHow = 'finished'): Step => ({
  kind: 'turn.ended',
  body: { turn, how, read, tools: 2, files: 1 },
});

export const madeUpSteps = { given, said, reported, ended };
