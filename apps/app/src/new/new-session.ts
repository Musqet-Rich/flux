import { commands } from '@flux/protocol';

import type { CommandState } from '../connection/commander.ts';
import type { Connection } from '../connection/connection.ts';
import type { Watchable, Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { Navigation } from '../page/navigation.ts';
import { dropMended } from './drop-mended.ts';
import type { Choice, NewFields } from './new-fields.ts';
import { newFields } from './new-fields.ts';
import { nextStarting } from './next-starting.ts';
import { onceListed } from './once-listed.ts';
import type { Places, Written } from './written-start.ts';
import { writtenStart } from './written-start.ts';

// How far the start of a session has come. `sent`: until its box has answered there is no other, or
// there could be two. `done`: until the list has the session.
export type Starting =
  | { is: 'nothing' }
  | { is: 'sent'; id: string; box: string; state: CommandState['state']; isWithdrawn: boolean }
  // `where`: the folder or repo it was to work in, by its name, or empty.
  | { is: 'refused'; box: string; where: string; isRepo: boolean; code: string };

// What is written for a session that is not there yet, and its start. It outlives the screen, and
// what is written stays until there is a session that has it.
export interface NewSession extends NewFields {
  starting: Watched<Starting>;
  // Does nothing while another start is on its way, or with nothing written.
  // `repo`, `under`: what the choice of one comes to now, on that box.
  start: (box: string, choice?: Choice, work?: Partial<Pick<Written, 'repo' | 'under'>>) => void;
  // If the box has not begun by then. What is written stays.
  withdraw: () => void;
}

interface Parts {
  connection: Pick<Connection, 'command' | 'dismiss' | 'sessions'>;
  navigation: Pick<Navigation, 'now' | 'open'>;
  isPhone: Watched<boolean>;
  attached: Places['attached'];
}

const isEnded = (starting: Starting): boolean =>
  starting.is !== 'sent' || starting.state === 'no_answer';

const sentAs = (id: string, now: Starting): Extract<Starting, { is: 'sent' }> | undefined =>
  now.is === 'sent' && now.id === id ? now : undefined;

// Whoever has gone elsewhere finds the session in the list.
const isOnScreen = (
  { session, isChat, settings }: ReturnType<Navigation['now']>,
  isPhone: boolean,
): boolean => session === undefined && settings === undefined && (isChat || !isPhone);

const takeBack = (connection: Parts['connection'], starting: Watchable<Starting>): void => {
  const now = starting.now();
  if (now.is !== 'sent' || now.isWithdrawn) return;
  starting.set({ ...now, isWithdrawn: true });
  connection.command('cancel', now.box, { command: now.id });
};

const sessionOf = ({ answer }: Extract<CommandState, { state: 'done' }>): string | undefined =>
  commands.isAnswer('session.open', answer) ? answer.session : undefined;

const follow = (sent: Watched<CommandState>, hears: (state: CommandState) => void): void => {
  const look = (): void => {
    hears(sent.now());
  };
  sent.watch(look);
  look();
};

export const newSession = ({ connection, navigation, isPhone, ...hands }: Parts): NewSession => {
  const fields = newFields.make();
  const starting = watched<Starting>({ is: 'nothing' });
  const places = { ...fields, ...hands };
  dropMended({ ...fields, starting });

  const begun = (id: string, written: Written, session?: string): void => {
    if (!sentAs(id, starting.now())) return;
    writtenStart.begun(places, written);
    starting.set({ is: 'nothing' });
    if (session !== undefined && isOnScreen(navigation.now(), isPhone.now()))
      navigation.open(session);
  };
  const heard = (id: string, written: Written, state: CommandState): void => {
    const now = sentAs(id, starting.now());
    if (!now) return;
    if (state.state === 'done') {
      const session = sessionOf(state);
      starting.set({ ...now, state: 'done' });
      onceListed(connection, session, () => {
        begun(id, written, session);
      });
      return;
    }
    const next = nextStarting(now, written, state);
    starting.set(next);
    // It is said on the screen for a new session, and nowhere else.
    if (next.is !== 'sent') connection.dismiss(id);
  };

  return {
    ...fields,
    starting,
    start: (to, choice = newFields.byDefault, { repo, under } = {}) => {
      const written = isEnded(starting.now())
        ? writtenStart.take(places, to, { choice, repo, under })
        : undefined;
      if (!written) return;
      const { args, needs } = writtenStart.orderOf(written, to);
      const sent = connection.command('session.open', to, args, needs);
      starting.set({ is: 'sent', id: sent.id, box: to, state: 'sending', isWithdrawn: false });
      follow(sent, (state) => {
        heard(sent.id, written, state);
      });
    },
    withdraw: () => {
      takeBack(connection, starting);
    },
  };
};
