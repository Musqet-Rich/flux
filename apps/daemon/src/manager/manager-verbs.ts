import { answerTarget } from './answer-target.ts';
import { closeTarget } from './close-target.ts';
import { listFleet } from './list-fleet.ts';
import { openTarget } from './open-target.ts';
import { readTarget } from './read-target.ts';
import { renameTarget } from './rename-target.ts';
import { sendToTarget } from './send-to-target.ts';
import { waitTarget } from './wait-target.ts';

// The manager verbs (ADR 0025), one file each, gathered for manager-control.ts's dispatch.
export const managerVerbs: {
  list: typeof listFleet;
  open: typeof openTarget;
  send: typeof sendToTarget;
  close: typeof closeTarget;
  rename: typeof renameTarget;
  read: typeof readTarget;
  wait: typeof waitTarget;
  answer: typeof answerTarget;
} = {
  list: listFleet,
  open: openTarget,
  send: sendToTarget,
  close: closeTarget,
  rename: renameTarget,
  read: readTarget,
  wait: waitTarget,
  answer: answerTarget,
};
