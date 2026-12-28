import { chmodSync, rmSync } from 'node:fs';
import type { Socket } from 'node:net';
import { createServer } from 'node:net';

import { errorCode } from '../error-code.ts';
import { StartError } from '../start-error.ts';
import { CommandFailedError } from './command-failed-error.ts';
import type { Terminal } from './terminal.ts';
import type { TerminalCommand } from './terminal-command.ts';
import { terminalCommand } from './terminal-command.ts';
import { terminalSocket } from './terminal-socket.ts';

// Something is wrong with fluxd.
type Fault = (error: unknown) => void;

export interface TerminalOptions {
  folder: string;
  // Does what was typed, until it is done. A `CommandFailedError` is told there.
  run: (command: TerminalCommand, terminal: Terminal, fault: Fault) => Promise<void>;
  // Not called any more once this is closed: what is not done by then finds the box closed.
  fault: Fault;
}

const { read, send } = terminalSocket;

interface Served {
  terminal: Terminal;
  // The answer to the question that is open. Any other is none.
  answer: (to: unknown, text: unknown) => void;
}

// A list can be of any length, and the terminal takes no message without a limit. By whole letters,
// each of which takes at most twelve in a message.
const pieces = (text: string): string[] => text.match(/[^]{1,4096}/gu) ?? [''];

const serve = (socket: Socket): Served => {
  const gone = new AbortController();
  let asked = 0;
  let open: ((text?: string) => void) | undefined;
  const settle = (text?: string): void => {
    const waiting = open;
    open = undefined;
    waiting?.(text);
  };
  socket.on('close', () => {
    gone.abort();
    settle();
  });
  const ask = (question: string): Promise<string | undefined> => {
    asked += 1;
    send(socket, { ask: question, id: asked });
    const { promise, resolve } = Promise.withResolvers<string | undefined>();
    open = resolve;
    if (gone.signal.aborted) settle();
    return promise;
  };
  return {
    terminal: {
      say: (text) => {
        const parts = pieces(text);
        for (const [at, part] of parts.entries()) {
          send(socket, { say: part, more: at < parts.length - 1 });
        }
      },
      ask,
      gone: gone.signal,
    },
    answer: (to, text) => {
      if (to === asked && typeof text === 'string') settle(text);
    },
  };
};

const isTexts = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((one) => typeof one === 'string');

const listen = (path: string, take: (socket: Socket) => void): Promise<() => void> =>
  new Promise((resolve, reject) => {
    const sockets = new Set<Socket>();
    const server = createServer((socket) => {
      sockets.add(socket);
      socket.on('close', () => {
        sockets.delete(socket);
      });
      // A line that breaks closes too, and `close` is all that counts.
      socket.on('error', () => {});
      take(socket);
    });
    server.on('error', reject);
    server.listen(path, () => {
      chmodSync(path, 0o600);
      resolve(() => {
        server.close();
        for (const socket of sockets) socket.destroy();
      });
    });
  });

// Takes one command and does it.
const serveCommand = (
  socket: Socket,
  { run, fault }: Pick<TerminalOptions, 'run' | 'fault'>,
): void => {
  const { terminal, answer } = serve(socket);
  const finish = async (command: TerminalCommand): Promise<void> => {
    try {
      await run(command, terminal, fault);
      send(socket, { done: true });
    } catch (error) {
      const isPlain = error instanceof CommandFailedError;
      if (!isPlain) fault(error);
      send(socket, {
        failed: isPlain ? error.message : 'something went wrong in the fluxd that runs',
      });
    }
    socket.end();
  };
  let isAsked = false;
  read(socket, ({ args, answer: text, to }) => {
    if (isAsked) {
      answer(to, text);
      return;
    }
    isAsked = true;
    const command = isTexts(args) ? terminalCommand(args) : undefined;
    if (command === undefined) {
      send(socket, { failed: 'the fluxd that runs does not know this command. Restart it.' });
      socket.end();
    } else {
      void finish(command);
    }
  });
};

// Longer than this and a Mac has no room for it. Linux has a little more.
const longestPath = 103;

// Takes the commands typed at the terminal. Only for whoever holds the folder (`holdFolder`): a
// socket that is there was left by a fluxd that was killed. Gives what ends it.
export const terminalServer = async ({
  folder,
  run,
  fault,
}: TerminalOptions): Promise<() => void> => {
  const path = terminalSocket.pathIn(folder);
  if (Buffer.byteLength(path) > longestPath) {
    throw new StartError(
      `the name of the data folder ${folder} is too long. Set FLUXD_DATA to a shorter one.`,
    );
  }
  let isClosed = false;
  const tellFault: Fault = (error) => {
    if (!isClosed) fault(error);
  };
  try {
    rmSync(path, { force: true });
    const close = await listen(path, (socket) => {
      serveCommand(socket, { run, fault: tellFault });
    });
    return () => {
      isClosed = true;
      close();
    };
  } catch (error) {
    const why = errorCode(error) ?? 'unknown error';
    throw new StartError(`the commands at the terminal cannot work in ${folder}: ${why}`);
  }
};
