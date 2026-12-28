import type { Message, QueueItem, SessionState, TurnHow } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { AgentHistory, BackgroundWork, TurnEnded } from '../agent/agent.ts';
import type { Draft } from '../log/log-store.ts';
import type { SessionLog } from './session-log.ts';
import { splitText } from './split-text.ts';
import type { Turn } from './turn.ts';
import { turnResult } from './turn-result.ts';
import { usageLines } from './usage-lines.ts';

// A message on its way from the queue to the agent.
export interface GivenMessage {
  readonly item: QueueItem;
  readonly message: Message;
  // Whether the agent was handed it, so that only the agent can say what became of it.
  sent: boolean;
}

export interface Cut {
  readonly how: 'cut' | 'failed';
  // For the person.
  readonly text: string;
  readonly given: readonly GivenMessage[];
  readonly history: AgentHistory;
  // Whether what is in the queue waits for somebody to look first.
  readonly hold: boolean;
}

const longestNote = 2000;

const noteText = (log: SessionLog, text: string): Draft =>
  log.entry('note', { text: text.slice(0, longestNote) });

const working = (
  log: SessionLog,
  { id, openedBy }: Turn,
  more: Pick<Partial<SessionState>, 'background'> = {},
): Draft =>
  log.change({
    ...more,
    run: 'working',
    why: null,
    doing: 'turn',
    // The end of the one before must not be carried over into it.
    turn: { id, openedBy, how: null, ended: null },
  });

const over = (
  log: SessionLog,
  { id, openedBy }: Turn,
  how: TurnHow,
  change: Pick<SessionState, 'run' | 'why' | 'background'>,
): Draft => log.change({ ...change, doing: 'none', turn: { id, openedBy, how, ended: log.now() } });

// `isStart`: no process of the agent runs yet, so none of its background work does either.
const begin = (
  log: SessionLog,
  turn: Turn,
  { item, message }: GivenMessage,
  isStart: boolean,
): Draft[] => [
  log.entry('queue', { ...item, status: 'given', turn: turn.id, message: null }),
  log.entry('msg.user', { ...message, id: item.id, from: item.from, turn: turn.id }),
  working(log, turn, isStart ? { background: null } : {}),
];

const say = (log: SessionLog, turn: Turn, text: string): Draft[] =>
  splitText(text).map((piece) => log.entry('msg.agent', { turn: turn.id, text: piece }));

const end = (log: SessionLog, turn: Turn, event: TurnEnded, read: string[]): readonly Draft[] => {
  const { how, reason, text, run, why } = turnResult(event, turn.said);
  const { files, fast } = event;
  return [
    log.entry('turn.ended', {
      turn: turn.id,
      how,
      reason,
      read,
      tools: turn.tools,
      ...(files !== undefined && { files }),
      ...(fast !== undefined && { fast }),
      usage: usageLines(event.usage),
    }),
    ...(text === undefined ? [] : [noteText(log, text)]),
    over(log, turn, how, { run, why }),
  ];
};

// To the front of the queue. It keeps its place, which goes by its first entry, and is a steer from
// now on, so that no later one gets before it.
const takeBack = (
  log: SessionLog,
  { item, message }: GivenMessage,
  status: 'waiting' | 'held',
): Draft => log.entry('queue', { ...item, mode: 'steer', status, turn: null, message });

// For a turn that the agent did not close itself, once its process is gone. Its history says what
// it had read (4-session-life, 3.2).
const cut = (log: SessionLog, turn: Turn, { how, text, given, history, hold }: Cut): Draft[] => {
  const unread = given.filter(({ item }) => !history.read.has(item.id));
  const isUnsure = ({ sent }: GivenMessage): boolean => sent && history.doubtful;
  const waiting = log.queue().filter(({ status }) => status === 'waiting');
  return [
    log.entry('turn.ended', {
      turn: turn.id,
      how,
      read: given.map(({ item }) => item.id).filter((id) => history.read.has(id)),
      unsure: unread.filter((one) => isUnsure(one)).map(({ item }) => item.id),
      tools: turn.tools,
    }),
    noteText(log, text),
    ...unread
      .filter((one) => !isUnsure(one))
      .map((one) => takeBack(log, one, hold ? 'held' : 'waiting')),
    ...(hold ? waiting.map((item) => log.entry('queue', { ...item, status: 'held' })) : []),
    over(log, turn, how, { run: 'needs_you', why: how, background: null }),
  ];
};

const background = (log: SessionLog, work: readonly BackgroundWork[]): Draft => {
  const before = log.state()?.background ?? [];
  const list = work
    // The log takes no other id, and no button could name it.
    .filter(({ id }) => ids.isRandom(id))
    .map(({ id, description }) => ({
      id,
      title: description,
      since: before.find((one) => one.id === id)?.since ?? log.now(),
    }));
  return log.change({ background: list.length === 0 ? null : list });
};

// What each step of a turn writes.
export const turnEntries = { working, begin, say, end, cut, takeBack, background, note: noteText };
