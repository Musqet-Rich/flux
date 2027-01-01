import { Asker } from '../../app/src/connection/asker.ts';
import type { SessionView } from '../../app/src/connection/live-session.ts';
import { LiveSession } from '../../app/src/connection/live-session.ts';
import { readEntries } from '../../app/src/connection/read-entries.ts';
import type { HandApp } from './hand-app.ts';

// The code of the app that follows a session, on lines that are made by hand.
export interface FollowingApp {
  // It has a new line, and asks for what it lacks.
  connect: () => void;
  // What came on the line since is taken in.
  read: () => void;
  // The line is gone.
  lost: () => void;
  view: () => SessionView;
  // How often it asked for a page.
  asked: () => number;
}

export const followingApp = (session: string, line: () => HandApp): FollowingApp => {
  const asker = new Asker(60_000);
  const live = new LiveSession(asker, session);
  let app: HandApp | undefined;
  let at = 0;
  let asked = 0;
  const read = (): void => {
    for (let frame = app?.frames[at]; frame !== undefined; frame = app?.frames[at]) {
      at += 1;
      if (frame.type === 'res') asker.answer(frame);
      if (frame.type === 'live' && frame.topic === 'entries') {
        live.entries(readEntries((frame.data as { entries: string[] }).entries));
      }
    }
  };
  return {
    connect: () => {
      const next = line();
      next.hello();
      app = next;
      at = 0;
      asker.ready((frame) => {
        asked += 1;
        next.say(frame);
      }, []);
      live.load();
      read();
    },
    read,
    lost: () => {
      app?.gone();
      asker.lost();
      live.lost();
    },
    view: () => live.view.now(),
    asked: () => asked,
  };
};
