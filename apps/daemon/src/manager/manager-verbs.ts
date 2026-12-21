import { answerTarget } from './answer-target.ts';
import { listFleet } from './list-fleet.ts';
import { openTarget } from './open-target.ts';
import { readTarget } from './read-target.ts';
import { sendToTarget } from './send-to-target.ts';
import { updateTarget } from './update-target.ts';

// The manager verbs (ADR 0025), one file each, gathered for manager-control.ts's dispatch.
export const managerVerbs: {
  list: typeof listFleet;
  open: typeof openTarget;
  send: typeof sendToTarget;
  update: typeof updateTarget;
  read: typeof readTarget;
  answer: typeof answerTarget;
} = {
  list: listFleet,
  open: openTarget,
  send: sendToTarget,
  update: updateTarget,
  read: readTarget,
  answer: answerTarget,
};
