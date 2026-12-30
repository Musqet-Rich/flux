import type { SessionRow } from '@flux/protocol';

import type { NoticeBoard } from '../page/notice-board.ts';
import type { AskChange } from './ask-change.ts';
import { titleText } from './title-text.ts';

export interface Directing {
  // Makes this session the Director, and the one before it an ordinary one. With `null` there is
  // none. `seen`: the stamp of what the operator saw, so that nobody else's choice is undone.
  direct: (session: string | null, seen: number | null) => void;
}

export const directing = (
  ask: AskChange,
  board: NoticeBoard,
  find: (session: string) => SessionRow | undefined,
): Directing => {
  let isAsking = false;
  // The answer to a change may be here before the change itself.
  let mine = 0;
  const change = async (session: string | null, seen: number | null): Promise<void> => {
    const body = { name: 'director', value: session };
    const stamp = Math.max(mine, seen ?? 0);
    const now = await ask({ kind: 'setting', body, stamp: stamp === 0 ? null : stamp });
    isAsking = false;
    if (now === undefined) return;
    mine = now;
    const title = titleText((session === null ? undefined : find(session))?.title ?? '');
    board.show({
      text: session === null ? 'There is no Director now.' : `“${title}” is the Director now.`,
    });
  };
  return {
    direct: (session, seen) => {
      // A second press on the way would only be told that the first was quicker.
      if (isAsking) return;
      isAsking = true;
      void change(session, seen);
    },
  };
};
