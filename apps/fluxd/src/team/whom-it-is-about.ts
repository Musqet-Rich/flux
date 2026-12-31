import { commands, ids, settings } from '@flux/protocol';

import type { Change } from '../log/facts.ts';
import type { LogStore } from '../log/log-store.ts';

// What is written all the time and tells nothing of whether a manager is to be woken.
const saysNothing = new Set(['msg.agent', 'msg.user', 'msg.file', 'note', 'notes', 'box.info']);
// What names its session, or is told apart below.
const isPlain = new Set([
  'queue',
  'report',
  'turn.ended',
  'session.state',
  'session.mark',
  'session.created',
  'command',
  'command.result',
  'setting',
]);

// Those that make no wake due at once: what they bring is a cause for whoever is above only after some seconds
// (`whenDue`).
// Not a command: a session that the operator stopped may go on by it, and what it asked before counts at once.
const canWait = new Set(['queue', 'session.state', 'session.created', 'command.result']);

const director = settings.writeName({ sort: 'director' });
const prefix = 'session:';

// The session that a command is for, the one that gave it, and one that it names. Nothing if that is not
// plain: it is not here yet, or this version does not know what it does.
const ofCommand = (
  log: Pick<LogStore, 'command'>,
  id: string,
): { sessions: string[]; isLater: boolean } | undefined => {
  const asked = log.command(id)?.body;
  if (!asked || !commands.has(asked.name) || !commands.understands(asked.name, asked.args)) {
    return undefined;
  }
  const { name, args, to, by } = asked;
  const named = name === 'session.take' && commands.understands(name, args) ? [args.session] : [];
  const isOrder = by.startsWith(prefix);
  const giver = isOrder ? [by.slice(prefix.length)] : [];
  const isLater = isOrder && name !== 'session.stop';
  return { sessions: [...(ids.isSession(to) ? [to] : []), ...giver, ...named], isLater };
};

export interface Whom {
  readonly sessions: ReadonlySet<string>;
  // Whether those above them can be looked at a few seconds later, and nobody is woken later for it. Not after
  // the result of what the operator asked for, nor of any Stop: one that was refused holds nothing back any more.
  readonly canWait: boolean;
}

// The sessions that what was written is about, for whether a manager is to be woken: only those above them
// may be, or not any more. `all`: it is not plain, or it is about every manager. A manager that is wrongly
// left out is not woken, so whatever is not surely about these is about all.
export const whomItIsAbout = (
  log: Pick<LogStore, 'command'>,
  { kinds, sessions, mended, commands: came, settings: names, isUnclear }: Change,
): Whom | 'all' => {
  const told = [...kinds].filter((kind) => !saysNothing.has(kind));
  if (mended.length > 0) return 'all';
  if (told.length === 0) return { sessions: new Set(), canWait: true };
  if (isUnclear || names.has(director) || told.some((kind) => !isPlain.has(kind))) return 'all';
  const whom = new Set(sessions);
  let isLater = told.every((kind) => kind === 'setting' || canWait.has(kind));
  for (const id of came) {
    const those = ofCommand(log, id);
    if (!those) return 'all';
    for (const one of those.sessions) whom.add(one);
    isLater &&= those.isLater;
  }
  return { sessions: whom, canWait: isLater };
};
