import type { SessionRow } from '@flux/protocol';

import type { NoticeBoard } from '../page/notice-board.ts';
import type { AskChange } from './ask-change.ts';
import { titleText } from './title-text.ts';

export interface Directing {
  // Makes this session the Director, and the one before it an ordinary one. With `null` there is
  // none. `seen`: the stamp of what the operator saw, so that no later choice is undone, also none that
  // was made here while a session was on its way that is to be it.
  direct: (session: string | null, seen: number | null) => void;
}

export const directing = (
  ask: AskChange,
  board: NoticeBoard,
  find: (session: string) => SessionRow | undefined,
): Directing => {
  // What is on its way, if anything is.
  let asked: { session: string | null } | undefined;
  const change = async (session: string | null, seen: number | null): Promise<void> => {
    const body = { name: 'director', value: session };
    const now = await ask({ kind: 'setting', body, stamp: seen });
    asked = undefined;
    if (now === undefined) return;
    const title = titleText((session === null ? undefined : find(session))?.title ?? '');
    board.show({
      text: session === null ? 'There is no Director now.' : `“${title}” is the Director now.`,
    });
  };
  return {
    direct: (session, seen) => {
      // A second press on the way would only be told that the first was quicker.
      if (asked?.session === session) return;
      if (asked) {
        const text =
          'The Director was not changed. The change before this one is still on its way.';
        board.show({ text, isRefusal: true });
        return;
      }
      asked = { session };
      void change(session, seen);
    },
  };
};
