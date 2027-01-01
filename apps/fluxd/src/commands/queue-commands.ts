import type { Message, QueueItem } from '@flux/protocol';
import { commands, isAgentCommand } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import type { SessionLog } from '../session/session-log.ts';
import { turnEntries } from '../session/turn-entries.ts';
import type { Outcome } from './outcome.ts';
import { waitsForNothing } from './waits-for-nothing.ts';
import { whyNotTaken } from './why-not-taken.ts';

const names = ['queue.edit', 'queue.remove', 'queue.now'] as const;

const edit = (log: SessionLog, item: QueueItem, { text, attachments = null }: Message): Draft[] => [
  // Nothing of the old one stays, but for what it answers, of which no edit says anything. A command
  // answers nothing.
  log.entry('queue', {
    ...item,
    message: {
      text,
      attachments,
      whole: null,
      reply: isAgentCommand(text) ? null : item.message?.reply,
    },
  }),
];

const remove = (log: SessionLog, item: QueueItem): Draft[] => [
  log.entry('queue', { ...item, status: 'removed', message: null }),
  ...(item.onlyToKnow !== true && log.queue().length === 1 ? waitsForNothing(log) : []),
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
  const find = (id: string): QueueItem | undefined =>
    [...log.queue(), ...log.toKnow()].find((one) => one.id === id);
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
    if (item?.onlyToKnow === true) return { refused: 'only_to_know' };
    return item
      ? { entries: now(log, item), session: log.session, isFreed: true }
      : { refused: 'not_possible' };
  }
  return { refused: 'unsupported' };
};

export const queueCommands = { names, toQueue, remove };
