import type { Socket } from 'node:net';
import { connect } from 'node:net';
import type { Readable } from 'node:stream';

import { errorCode } from '../error-code.ts';
import { terminalSocket } from './terminal-socket.ts';

// Who typed the command.
export interface Typist {
  input: Readable;
  print: (text: string) => void;
  complain: (sentence: string) => void;
}

const noFluxd = new Set(['ENOENT', 'ECONNREFUSED']);

const whyNot = (error: Error, folder: string): string => {
  const code = errorCode(error);
  return code !== undefined && noFluxd.has(code)
    ? `no fluxd is running on ${folder}. Start one with \`fluxd\` and try again.`
    : `the fluxd that runs on ${folder} cannot be reached: ${code ?? 'unknown error'}`;
};

interface Answers {
  open: (question: unknown) => void;
  // Whether one was open.
  close: () => boolean;
}

// Sends the first line that is typed after a question. What was typed before it is no answer.
// `nobody` is called when there is a question and nobody can answer any more.
const answers = (input: Readable, socket: Socket, nobody: () => void): Answers => {
  let question: unknown;
  let typed = '';
  let isOver = false;
  input.setEncoding('utf8');
  input.on('data', (text: string) => {
    typed += text;
    if (!typed.endsWith('\n')) return;
    const [line = ''] = typed.split('\n');
    typed = '';
    // Without a question it is an answer to none, and fluxd drops it.
    terminalSocket.send(socket, { answer: line, to: question });
    question = undefined;
  });
  input.on('end', () => {
    isOver = true;
    if (question !== undefined) nobody();
  });
  return {
    open: (asked) => {
      question = asked;
      if (isOver) nobody();
    },
    close: () => {
      const wasOpen = question !== undefined;
      question = undefined;
      return wasOpen;
    },
  };
};

// Has the fluxd that runs on this folder do a command, and shows what it says and asks. Gives the
// exit code. If this program ends, however it does, the running fluxd sees that and ends the command.
export const terminalClient = (
  folder: string,
  args: readonly string[],
  { input, print, complain }: Typist,
): Promise<number> => {
  const { promise, resolve } = Promise.withResolvers<number>();
  const socket = connect(terminalSocket.pathIn(folder));
  let code: number | undefined;
  const end = (sentence?: string): void => {
    if (code !== undefined) return;
    if (typist.close()) print('\n');
    code = sentence === undefined ? 0 : 1;
    if (sentence !== undefined) complain(sentence);
  };
  const typist = answers(input, socket, () => {
    end('it asks something, and nobody is there to answer');
    socket.destroy();
  });
  socket.on('connect', () => {
    terminalSocket.send(socket, { args });
  });
  terminalSocket.read(socket, ({ say, ask, id, done, failed }) => {
    if (typeof say === 'string') print(`${typist.close() ? '\n' : ''}${say}\n`);
    if (typeof ask === 'string') {
      print(ask);
      typist.open(id);
    }
    if (typeof failed === 'string') end(failed);
    if (done === true) end();
  });
  socket.on('error', (error) => {
    end(whyNot(error, folder));
  });
  socket.on('close', () => {
    end('the fluxd that runs has stopped');
    input.destroy();
    resolve(code ?? 1);
  });
  return promise;
};
