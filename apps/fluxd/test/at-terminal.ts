import { PassThrough } from 'node:stream';

import { terminalClient } from '../src/terminal/terminal-client.ts';

// Somebody who typed a command, over the real socket.
export interface AtTerminal {
  // Types a line, as soon as this is on the screen, below what was waited for before.
  answer: (question: string, line: string) => Promise<void>;
  // What is on the screen until this is, below what was waited for before.
  until: (text: string) => Promise<string>;
  type: (line: string) => void;
  // There is no more to come from the keyboard.
  leave: () => void;
  screen: () => string;
  complaints: string[];
  code: Promise<number>;
}

export const atTerminal = (folder: string, ...args: readonly string[]): AtTerminal => {
  const input = new PassThrough();
  const complaints: string[] = [];
  let screen = '';
  let seen = 0;
  let changed = Promise.withResolvers<void>();
  const code = terminalClient(folder, args, {
    input,
    isPerson: true,
    print: (text) => {
      screen += text;
      changed.resolve();
      changed = Promise.withResolvers();
    },
    complain: (sentence) => {
      complaints.push(sentence);
    },
  });
  const until = async (text: string): Promise<string> => {
    const at = screen.indexOf(text, seen);
    if (at === -1) {
      await changed.promise;
      return until(text);
    }
    const from = seen;
    seen = at + text.length;
    return screen.slice(from, seen);
  };
  const type = (line: string): void => {
    input.write(`${line}\n`);
  };
  return {
    until,
    type,
    answer: async (question, line) => {
      await until(question);
      type(line);
    },
    leave: () => {
      input.end();
    },
    screen: () => screen,
    complaints,
    code,
  };
};
