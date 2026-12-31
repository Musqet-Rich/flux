import type { QueueItem } from '@flux/protocol';
import { fluxItem } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import type { SessionLog } from './session-log.ts';

const goOn = 'Now carry on where you stopped.';
const goByThePerson =
  'Do not go on with your last work by yourself: go by what the operator says next.';

const placeOf = (folder: string, branch: string): string =>
  `This is from Flux. From now on you work in the folder ${folder}, on the branch "${branch}". It is a worktree for this session alone. What you were told about your folder before is out of date, and what you had changed there without a commit is not here.`;

// The agent has yet to hear where it works, also if it is not to do any more what else the message
// says: the system prompt in its history names the old folder. Nothing for any other message.
const keep = (log: SessionLog, item: QueueItem, status: 'waiting' | 'held'): Draft | undefined => {
  const { folder, branch } = log.state() ?? {};
  if (!fluxItem.isOfItsWork(item) || typeof folder !== 'string' || typeof branch !== 'string') {
    return undefined;
  }
  const place = placeOf(folder, branch);
  if (item.message?.text.startsWith(place) !== true) return undefined;
  const text = `${place} ${goByThePerson}`;
  return log.entry('queue', { ...item, status, turn: null, message: { text } });
};

// What tells the agent that it has a worktree now, and how it is to go on.
export const folderMessage = { goOn, goByThePerson, placeOf, keep };
