import type { SessionLog } from './session-log.ts';

const word =
  'No more has come of a file of your message for 10 minutes. The message goes to the agent as soon as the file is here, and what you wrote after it goes first. The file comes from the device that you wrote it on, so open Flux there, or take the file out of the message.';

// What to tell the person of files that are late, unless that was said since.
export const wordOfLate = (log: SessionLog, since: number): string | undefined => {
  // The newest first.
  for (const { kind, body, time } of log.chat()) {
    if (time < since) break;
    if (kind === 'note' && body.text === word) return undefined;
  }
  return word;
};
