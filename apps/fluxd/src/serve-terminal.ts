import type { BoxRoom } from './connection/box-room.ts';
import type { Box } from './open-box.ts';
import type { News } from './members/member-news.ts';
import { membersCommand } from './terminal/members-command.ts';
import { pairCommand } from './terminal/pair-command.ts';
import { relayCommand } from './terminal/relay-command.ts';
import { removeCommand } from './terminal/remove-command.ts';
import type { TerminalOptions } from './terminal/terminal-server.ts';
import { terminalServer } from './terminal/terminal-server.ts';
import { type UpdateCommandParts, updateCommand } from './terminal/update-command.ts';
import { unsetRelay } from './unset-relay.ts';

export interface ServeTerminalOptions {
  folder: string;
  box: Box;
  // Not the one of the box: what is written here may not get in before the `box.info`.
  store: Box['log']['store'];
  env: NodeJS.ProcessEnv;
  room: Pick<BoxRoom, 'desk' | 'arrival'>;
  relays: () => readonly string[];
  // Nothing if this fluxd cannot be updated.
  updates: UpdateCommandParts['updates'];
  // Passes on what was changed at the terminal to every member that is connected.
  tell: (news: News) => void;
  // Something is wrong with fluxd.
  fault: (error: unknown) => void;
  now: () => number;
}

// Takes the commands typed at this machine. Gives what ends it.
export const serveTerminal = async (options: ServeTerminalOptions): Promise<() => void> => {
  const { folder, box, store, env, room, relays, updates, tell, fault, now } = options;
  const { desk, arrival } = room;
  const { id: self, members, pair } = box;
  const unset = unsetRelay(env);
  const run: TerminalOptions['run'] = async (command, terminal, tellFault) => {
    if (command.type === 'pair') {
      await pairCommand(terminal, command.member, {
        desk,
        key: pair.publicKey,
        relays,
        arrival,
        fault: tellFault,
      });
    } else if (command.type === 'members') {
      membersCommand(terminal, members, self, command.id);
    } else if (command.type === 'relay') {
      await relayCommand(terminal, command.to, { self, members, store, relays, unset });
    } else if (command.type === 'update' || command.type === 'at-work') {
      await updateCommand(terminal, command, { updates, store });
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
