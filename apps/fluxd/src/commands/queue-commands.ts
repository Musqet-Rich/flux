import type { Message, QueueItem, SessionState } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import type { SessionLog } from '../session/session-log.ts';
import { turnEntries } from '../session/turn-entries.ts';
import type { Outcome } from './outcome.ts';
import { whyNotTaken } from './why-not-taken.ts';

const names = ['queue.edit', 'queue.remove', 'queue.now'] as const;

// Why no turn may start, as somebody has to do something about who pays or about the agent.
const reasons = new Set<unknown>([
  'no_account',
  'sign_in',
  'other_account',
  'no_answer',
  'unusable_agent',
]);

// It waited only because of a message that is gone, and no later look would say otherwise. After a
// turn that ran out it is the turn that waits.
const waitsForNothing = ({ why, turn }: Partial<SessionState>): boolean =>
  reasons.has(why) && turn?.how !== 'out';

const edit = (log: SessionLog, item: QueueItem, { text, attachments = null }: Message): Draft[] => [
  // Nothing of the old one stays.
  log.entry('queue', { ...item, message: { text, attachments, whole: null } }),
];

const remove = (log: SessionLog, item: QueueItem): Draft[] => [
  log.entry('queue', { ...item, status: 'removed', message: null }),
  ...(log.queue().length === 1 && waitsForNothing(log.state() ?? {})
    ? [log.change({ run: 'finished', why: null, foundSignIns: null })]
    : []),
];

// It keeps its place, which goes by its first entry, so an older steer still goes before it. Like a
// new message it lets go of all that is held (4-session-life, 3.3 and 3.4).
const now = (log: SessionLog, item: QueueItem): Draft[] => [
  ...turnEntries.letGo(log),
  log.entry('queue', { ...item, mode: 'steer', status: 'waiting' }),
];

// What a command about a message in the queue comes to. One that the agent was given is not in it
// any more, unless it comes back unread.
const toQueue = (log: SessionLog, name: string, args: unknown): Outcome => {
  const find = (id: string): QueueItem | undefined => log.queue().find((one) => one.id === id);
  if (name === 'queue.edit' && commands.understands(name, args)) {
    const refused = whyNotTaken(args.edited);
    if (refused !== undefined) return { refused };
    const item = find(args.message);
    return item ? { entries: edit(log, item, args.edited) } : { refused: 'not_possible' };
  }
  if (name === 'queue.remove' && commands.understands(name, args)) {
    const item = find(args.message);
    return item ? { entries: remove(log, item) } : { refused: 'not_possible' };
  }
  if (name === 'queue.now' && commands.understands(name, args)) {
    const item = find(args.message);
    return item
      ? { entries: now(log, item), session: log.session, isFreed: true }
      : { refused: 'not_possible' };
  }
  return { refused: 'unsupported' };
};

export const queueCommands = { names, toQueue };
