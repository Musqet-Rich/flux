import type { Box } from './open-box.ts';
import { openBox } from './open-box.ts';
import { openDataFolder } from './open-data-folder.ts';
import { pairingDesk } from './pairing/pairing-desk.ts';
import { relays } from './relays.ts';
import { membersCommand } from './terminal/members-command.ts';
import { pairCommand } from './terminal/pair-command.ts';
import { removeCommand } from './terminal/remove-command.ts';
import type { TerminalOptions } from './terminal/terminal-server.ts';
import { terminalServer } from './terminal/terminal-server.ts';

export interface BoxOptions {
  env: NodeJS.ProcessEnv;
  home: string;
  // Says a sentence to the operator.
  warn: (sentence: string) => void;
  // Something is wrong with fluxd.
  fault: (error: unknown) => void;
  now?: () => number;
}

export interface RunningBox {
  folder: string;
  close: () => void;
}

// Nobody is connected yet.
const tell = (): void => {};

const serveTerminal = async (
  folder: string,
  box: Box,
  { env, fault, now = Date.now }: BoxOptions,
): Promise<() => void> => {
  const { id: self, members, pair } = box;
  const desk = pairingDesk(self, {
    own: pair,
    members,
    tell,
    // It connects again, and is known by its key then.
    joined: ({ line }) => {
      line.close();
    },
    now,
  });
  const at = relays(box.log.store, env);
  const run: TerminalOptions['run'] = async (command, terminal, tellFault) => {
    if (command.type === 'pair') {
      await pairCommand(terminal, command.member, {
        desk,
        key: pair.publicKey,
        relays: at,
        fault: tellFault,
      });
    } else if (command.type === 'members') {
      membersCommand(terminal, members, self, command.id);
    } else {
      await removeCommand(terminal, command.id, { self, members, tell, now });
    }
  };
  const closeTerminal = await terminalServer({ folder, run, fault });
  return () => {
    closeTerminal();
    // Before the box, or an open pairing would keep its strangers and the program.
    desk.close();
  };
};

// fluxd, from its data folder to the commands at the terminal. It runs until it is closed.
export const startBox = async (options: BoxOptions): Promise<RunningBox> => {
  const folder = openDataFolder(options.env, options.home, options.warn);
  const box = await openBox(folder, options.now, options.warn);
  try {
    const stop = await serveTerminal(folder, box, options);
    return {
      folder,
      close: () => {
        stop();
        box.close();
      },
    };
  } catch (error) {
    box.close();
    throw error;
  }
};
