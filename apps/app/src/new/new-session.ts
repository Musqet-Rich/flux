import type { CommandArgs } from '@flux/protocol';
import { commands } from '@flux/protocol';

import { cutEnds } from '../chat/cut-ends.ts';
import type { CommandState } from '../connection/commander.ts';
import type { Connection } from '../connection/connection.ts';
import type { Watchable, Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { Navigation } from '../page/navigation.ts';
import { dropMended } from './drop-mended.ts';
import { nextStarting } from './next-starting.ts';
import { onceListed } from './once-listed.ts';
import { titleOf } from './title-of.ts';

// How far the start of a session has come. `sent`: until its box has answered there is no other, or
// there could be two.
export type Starting =
  | { is: 'nothing' }
  | { is: 'sent'; id: string; box: string; state: CommandState['state']; isWithdrawn: boolean }
  | { is: 'refused'; box: string; folder: string; code: string };

interface Choice {
  model: string | null;
  effort: string | null;
}

// What is written for a session that is not there yet, and its start. It outlives the screen, and
// what is written stays until there is a session that has it.
export interface NewSession {
  draft: Watchable<string>;
  folder: Watchable<string>;
  // The box that was chosen, if any was.
  box: Watchable<string | null>;
  // The model and effort that were chosen, `null` for the default.
  choice: Watchable<Choice>;
  starting: Watched<Starting>;
  // Does nothing while another start is on its way, or with nothing written.
  start: (box: string, choice?: Choice) => void;
  // If the box has not begun by then. What is written stays.
  withdraw: () => void;
}

interface Parts {
  connection: Pick<Connection, 'command' | 'dismiss' | 'sessions'>;
  navigation: Pick<Navigation, 'now' | 'open'>;
  isPhone: Watched<boolean>;
}

interface Written {
  text: string;
  path: string;
  choice: Choice;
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

const byDefault: Choice = { model: null, effort: null };

const argsOf = ({ text, path, choice }: Written, box: string): CommandArgs['session.open'] => ({
  agent: 'claude',
  title: titleOf(text),
  message: { text },
  ...(path === '' ? {} : { repo: { box, folder: path } }),
  ...(choice.model !== null && { model: choice.model }),
  ...(choice.effort !== null && { effort: choice.effort }),
});

// What was written after its time had run out is for another one.
const empty = (
  { draft, folder, choice }: Pick<NewSession, 'draft' | 'folder' | 'choice'>,
  sent: string,
): void => {
  if (cutEnds(draft.now()) !== sent) return;
  draft.set('');
  folder.set('');
  choice.set(byDefault);
};

const takeBack = (connection: Parts['connection'], starting: Watchable<Starting>): void => {
  const now = starting.now();
  if (now.is !== 'sent' || now.isWithdrawn) return;
  starting.set({ ...now, isWithdrawn: true });
  connection.command('cancel', now.box, { command: now.id });
};

const follow = (sent: Watched<CommandState>, hears: (state: CommandState) => void): void => {
  const look = (): void => {
    hears(sent.now());
  };
  sent.watch(look);
  look();
};

export const newSession = ({ connection, navigation, isPhone }: Parts): NewSession => {
  const [draft, folder] = [watched(''), watched('')];
  const [box, choice] = [watched<string | null>(null), watched(byDefault)];
  const starting = watched<Starting>({ is: 'nothing' });
  dropMended({ folder, box, starting });

  const begun = (id: string, text: string, session?: string): void => {
    if (!sentAs(id, starting.now())) return;
    empty({ draft, folder, choice }, text);
    starting.set({ is: 'nothing' });
    if (session !== undefined && isOnScreen(navigation.now(), isPhone.now()))
      navigation.open(session);
  };
  const heard = (id: string, { text, path }: Written, state: CommandState): void => {
    const now = sentAs(id, starting.now());
    if (!now) return;
    if (state.state === 'done') {
      const { answer } = state;
      const session = commands.isAnswer('session.open', answer) ? answer.session : undefined;
      onceListed(connection, session, () => {
        begun(id, text, session);
      });
      return;
    }
    const next = nextStarting(now, path, state);
    starting.set(next);
    // It is said on the screen for a new session, and nowhere else.
    if (next.is !== 'sent') connection.dismiss(id);
  };

  return {
    draft,
    folder,
    box,
    choice,
    starting,
    start: (to, picked = byDefault) => {
      const written = { text: cutEnds(draft.now()), path: folder.now().trim(), choice: picked };
      if (!isEnded(starting.now()) || written.text === '') return;
      const sent = connection.command('session.open', to, argsOf(written, to));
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
