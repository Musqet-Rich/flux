import { reasonOf } from '../chat/reason-of.ts';
import type { Starting } from './new-session.ts';

export interface StartText {
  text: string;
  isBad: boolean;
}

const refusal = ({ folder, code }: Starting & { is: 'refused' }, name: string): string => {
  if (code === 'not_possible') {
    return folder === ''
      ? `The folder for your repos is not there on ${name}.`
      : `There is no folder ${folder} on ${name}.`;
  }
  if (code === 'unsupported') return `Flux on ${name} cannot start this session. Update it there.`;
  if (code === 'failed') return `The disk of ${name} is full.`;
  return `Not started: ${reasonOf(code)}.`;
};

// How the start of a session stands, for below what was written. `isUp`: whether there is a line to
// any box. `isAwake`: whether its own can be reached now.
export const startText = (
  starting: Starting,
  name: string,
  { isUp, isAwake }: { isUp: boolean; isAwake: boolean },
): StartText | undefined => {
  if (starting.is === 'nothing') return undefined;
  if (starting.is === 'refused') {
    return { text: `${refusal(starting, name)} Your message is still here.`, isBad: true };
  }
  if (starting.state === 'no_answer') {
    return {
      text: `${name} has not answered in time. Look in the list before you write it again.`,
      isBad: true,
    };
  }
  if (starting.isWithdrawn) return { text: 'Taking it back.', isBad: false };
  // No box has it yet, so it goes with the page.
  if (!isUp && starting.state === 'sending') {
    return {
      text: 'There is no connection. Keep this page open: it is sent once there is one.',
      isBad: false,
    };
  }
  return isAwake
    ? { text: `Starting on ${name}.`, isBad: false }
    : { text: `${name} is away. It starts when it is back.`, isBad: false };
};
