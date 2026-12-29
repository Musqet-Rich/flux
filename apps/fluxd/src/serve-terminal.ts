import type { Box } from './open-box.ts';
import { pairingDesk } from './pairing/pairing-desk.ts';
import type { News } from './members/member-news.ts';
import { membersCommand } from './terminal/members-command.ts';
import { pairCommand } from './terminal/pair-command.ts';
import { removeCommand } from './terminal/remove-command.ts';
import type { TerminalOptions } from './terminal/terminal-server.ts';
import { terminalServer } from './terminal/terminal-server.ts';

export interface ServeTerminalOptions {
  folder: string;
  box: Box;
  relays: () => readonly string[];
  // Passes on what was changed at the terminal to every member that is connected.
  tell: (news: News) => void;
  // Something is wrong with fluxd.
  fault: (error: unknown) => void;
  now: () => number;
}

// Takes the commands typed at this machine. Gives what ends it.
export const serveTerminal = async (options: ServeTerminalOptions): Promise<() => void> => {
  const { folder, box, relays, tell, fault, now } = options;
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
  const run: TerminalOptions['run'] = async (command, terminal, tellFault) => {
    if (command.type === 'pair') {
      await pairCommand(terminal, command.member, {
        desk,
        key: pair.publicKey,
        relays,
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
