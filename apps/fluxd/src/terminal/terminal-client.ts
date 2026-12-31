import type { Socket } from 'node:net';
import { connect } from 'node:net';
import type { Readable } from 'node:stream';

import { errorCode } from '../error-code.ts';
import { CommandFailedError } from './command-failed-error.ts';
import { ownFolder } from './own-folder.ts';
import { terminalCommand } from './terminal-command.ts';
import { terminalSocket } from './terminal-socket.ts';

// Who typed the command.
export interface Typist {
  input: Readable;
  // Whether a person types it and reads the answer: both are a terminal, and neither is a pipe or a
  // file.
  isPerson: boolean;
  print: (text: string) => void;
  complain: (sentence: string) => void;
  // Breaks the line, so that nobody waits for a fluxd that hangs.
  gone?: AbortSignal;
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
const answers = ({ input, isPerson }: Typist, socket: Socket, nobody: () => void): Answers => {
  let question: unknown;
  let typed = '';
  let isOver = !isPerson;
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

// If this program ends, however it does, the running fluxd sees that and ends the command.
const connectTo = (
  { folder, path }: { folder: string; path: string },
  args: readonly string[],
  from: Typist,
): Promise<number> => {
  const { input, print, complain } = from;
  const { promise, resolve } = Promise.withResolvers<number>();
  const socket = connect(terminalSocket.pathIn(path));
  let code: number | undefined;
  const end = (sentence?: string): void => {
    if (code !== undefined) return;
    if (typist.close()) print('\n');
    code = sentence === undefined ? 0 : 1;
    if (sentence !== undefined) complain(sentence);
  };
  const typist = answers(from, socket, () => {
    end('it asks something, and nobody is there to answer');
    socket.destroy();
  });
  from.gone?.addEventListener('abort', () => {
    socket.destroy();
  });
  socket.on('connect', () => {
    terminalSocket.send(socket, { args });
  });
  terminalSocket.read(socket, ({ say, more, ask, id, done, failed }) => {
    if (typeof say === 'string') {
      print(`${typist.close() ? '\n' : ''}${say}${more === true ? '' : '\n'}`);
    }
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
    end(
      'the line to the fluxd that runs broke before this was done. It may have been stopped. `fluxd members` shows what counts now.',
    );
    input.destroy();
    resolve(code ?? 1);
  });
  return promise;
};

// Those that only show something.
const asksNothing = (args: readonly string[]): boolean => {
  const command = terminalCommand(args);
  return (
    command?.type === 'members' ||
    command?.type === 'at-work' ||
    (command?.type === 'relay' && command.to === undefined)
  );
};

// Has the fluxd that runs on this folder do a command, and shows what it says and asks. Gives the
// exit code. What asks something is only for a person at a terminal: a pipe could say yes to digits
// that nobody compared.
export const terminalClient = (
  folder: string,
  args: readonly string[],
  from: Typist,
): Promise<number> => {
  const fail = (sentence: string): Promise<number> => {
    from.complain(sentence);
    from.input.destroy();
    return Promise.resolve(1);
  };
  if (!from.isPerson && terminalCommand(args)?.type === 'update') {
    return fail('only a person at a terminal can update fluxd, without a pipe or a file.');
  }
  if (!from.isPerson && !asksNothing(args)) {
    return fail(
      'this asks questions that only a person can answer. Run it at a terminal, without a pipe or a file for what it reads or writes.',
    );
  }
  try {
    return connectTo({ folder, path: ownFolder(folder) }, args, from);
  } catch (error) {
    if (error instanceof CommandFailedError) return fail(error.message);
    throw error;
  }
};
