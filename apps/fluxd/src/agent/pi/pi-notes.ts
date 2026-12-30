import type { GivenLine } from './given-line.ts';
import type { GivenMessages } from './given-messages.ts';
import { hashOf } from './hash-of.ts';

export interface PiNotes {
  // Pi reads this. Without an id it is not from Flux. `at`: the time that Pi gives it.
  readonly read: (id: string | undefined, words: string, at: unknown) => void;
  readonly dropped: (id: string) => void;
  // Over without ever being in the history.
  readonly done: (id: string) => void;
}

// What is written down of a message once Pi has it. Without such a line a history is still understood
// by the words of its messages, so a full disk stops nothing here.
export const piNotes = (given: GivenMessages, log: (text: string) => void): PiNotes => {
  const add = (line: GivenLine): void => {
    try {
      given.add(line);
    } catch {
      log('what Pi read could not be written down');
    }
  };
  return {
    read: (id, words, at) => {
      if (typeof at !== 'number') return;
      const read = { hash: hashOf(words), at };
      add(id === undefined ? { line: 'other', ...read } : { line: 'read', id, ...read });
    },
    dropped: (id) => {
      add({ line: 'dropped', id });
    },
    done: (id) => {
      add({ line: 'done', id });
    },
  };
};
