import type { SessionLog } from './session-log.ts';

const word =
  'A file of your message is still missing or cannot be read, and no more of it has come for 10 minutes. The message goes to the agent as soon as this box can read the file, and what you wrote after it goes first. If the file has not come yet, open Flux on the device that you wrote the message on. You can also take the file out of the message.';

// What to tell the person of files that are late, unless that was said since.
export const wordOfLate = (log: SessionLog, since: number): string | undefined => {
  // The newest first.
  for (const { kind, body, time } of log.chat()) {
    if (time < since) break;
    if (kind === 'note' && body.text === word) return undefined;
  }
  return word;
};
