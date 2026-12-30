import type { CommandArgs } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import { folderMessage } from '../session/folder-message.ts';
import type { SessionLog } from '../session/session-log.ts';
import { turnEntries } from '../session/turn-entries.ts';

const replaced =
  'The last turn stopped before its end. Your message goes in place of "carry on", so the agent is not told to look how far it came, or to finish that work.';

// By writing, the person says how it goes on, and hears what that leaves out. A "carry on" from after
// a crash stays, as the agent has yet to hear what became of its work.
const carryOns = (log: SessionLog): Draft[] => {
  if (log.state()?.turn?.how !== 'out') return [];
  const ours = log.queue().filter(({ from }) => from === 'flux');
  if (ours.length === 0) return [];
  return [
    ...ours.map((item) => folderMessage.keep(log, item, 'waiting') ?? turnEntries.drop(log, item)),
    turnEntries.note(log, replaced),
  ];
};

// A message from the operator joins the queue. That also lets go of what was held
// (4-session-life, 3.4).
export const messageEntries = (
  log: SessionLog,
  id: string,
  { message, mode }: CommandArgs['session.send'],
): Draft[] => [
  ...turnEntries.letGo(log),
  ...carryOns(log),
  log.entry('queue', {
    id,
    from: 'operator',
    mode,
    status: 'waiting',
    turn: null,
    reports: null,
    message,
  }),
];
