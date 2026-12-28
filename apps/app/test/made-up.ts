// What the tests need of the made-up network of the pretend fluxd. Not a test itself.
import type { Requests } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { Connection } from '../src/connection/connection.ts';
import type { SessionFeed } from '../src/connection/live-session.ts';
import type { SessionsView } from '../src/connection/session-list.ts';

// The session with several pages.
export const long = ({ sessions }: SessionsView): string => {
  const found = sessions.find(({ title }) => title === 'Check the guide');
  if (found === undefined) throw new Error('there is no long session');
  return found.session;
};

// Opens a session on the first box that is awake. Gives back how to learn its id once it is open.
export const newSession = (
  connection: Connection,
  { boxes }: Requests['values.list']['result'],
): (() => string) => {
  const home = boxes.find(({ awake }) => awake);
  if (home === undefined) throw new Error('every box is asleep');
  const message = { text: 'Hello there' };
  const args = { agent: 'claude', title: 'New', message };
  const open = connection.command('session.open', home.box, args);
  return () => {
    const now = open.now();
    if (now.state !== 'done' || !commands.isAnswer('session.open', now.answer)) {
      throw new Error(`it is ${now.state}`);
    }
    return now.answer.session;
  };
};

// How much is there of the piece being written.
export const writtenLength = (feed: SessionFeed): number => feed.now().writing?.text.length ?? 0;
