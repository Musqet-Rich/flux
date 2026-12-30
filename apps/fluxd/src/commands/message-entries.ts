import type { CommandArgs } from '@flux/protocol';
import { fluxItem } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import { folderMessage } from '../session/folder-message.ts';
import type { SessionLog } from '../session/session-log.ts';
import { toKnow } from '../session/to-know.ts';
import { turnEntries } from '../session/turn-entries.ts';
import { worktreeEntries } from '../session/worktree-entries.ts';

interface Sent {
  readonly id: string;
  // Who sent it, as in the command.
  readonly by: string;
  readonly newId: () => string;
  readonly hasFiles?: boolean;
}

const replaced =
  'The last turn stopped before its end. Your message goes in place of "carry on", so the agent is not told to look how far it came, or to finish that work.';

// By writing, the person says how it goes on, and hears what that leaves out. A "carry on" from after
// a crash stays, as the agent has yet to hear what became of its work.
const carryOns = (log: SessionLog): Draft[] => {
  if (log.state()?.turn?.how !== 'out') return [];
  const ours = log.queue().filter((one) => fluxItem.isOfItsWork(one));
  if (ours.length === 0) return [];
  return [
    ...ours.map((item) => folderMessage.keep(log, item, 'waiting') ?? turnEntries.drop(log, item)),
    turnEntries.note(log, replaced),
  ];
};

// A message from the operator or a manager joins the queue. That also lets go of what was held
// (4-session-life, 3.4), and of a worktree that the agent asked for and that could not be made (3.5).
// One that is only to be known does none of this.
// `hasFiles`: all that belong to it are here, so that it can go.
export const messageEntries = (
  log: SessionLog,
  { id, by, newId, hasFiles = true }: Sent,
  { message, mode, sentTo, onlyToKnow }: CommandArgs['session.send'],
): Draft[] => {
  const isPerson = !by.startsWith('session:');
  const item = {
    id,
    from: isPerson ? 'operator' : by,
    status: 'waiting',
    turn: null,
    reports: null,
    ...(!isPerson && { sentTo }),
    message,
  } as const;
  if (onlyToKnow === true) return toKnow.arrives(log, { ...item, mode: 'queue', onlyToKnow });
  const givenUp = worktreeEntries.givenUp(log, newId, hasFiles);
  const isFirst = log.queue().every((one) => fluxItem.isOfItsWork(one));
  // What Flux says of that opens the turn, and a steer goes into the same one.
  const [first] =
    givenUp.length === 0 ? [] : log.queue().filter((one) => !fluxItem.isOfItsWork(one));
  return [
    ...turnEntries.letGo(log),
    ...(hasFiles && isPerson ? carryOns(log) : []),
    ...givenUp,
    ...(first ? [log.entry('queue', { ...first, mode: 'steer', status: 'waiting' })] : []),
    log.entry('queue', {
      ...item,
      mode: givenUp.length > 0 && isFirst ? 'steer' : mode,
    }),
  ];
};
