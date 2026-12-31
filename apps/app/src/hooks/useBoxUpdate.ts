import { useEffect } from 'react';

import type { AppParts } from '../page/app-parts.ts';
import { boxText } from '../page/box-text.ts';
import type { BoxRow } from '../page/member-rows.ts';
import type { UpdateNow } from '../update/update-text.ts';
import { updateText } from '../update/update-text.ts';
import type { MembersView } from './useMembers.ts';
import { useWatched } from './useWatched.ts';

export interface BoxUpdateView {
  now: UpdateNow;
  // `look`: only whether there is something newer. `now`: without waiting for what runs.
  ask: (args: { look?: true; now?: true }) => void;
}

// How the update of a box goes, and the way to ask it for one. The box decides all of it. `isOpen`: somebody
// looks at it, and then it looks for a newer version if it has not for a day.
export const useBoxUpdate = (
  { connection }: Pick<AppParts, 'connection'>,
  row: BoxRow,
  view: Pick<MembersView, 'inReach' | 'now'>,
  isOpen: boolean,
): BoxUpdateView => {
  const { box } = row;
  const { state } = useWatched(connection.values);
  const mine = useWatched(connection.commands).filter(
    ({ name, to }) => name === 'box.update' && to === box,
  );
  const isAwake = boxText.isAwake(row, view);
  const now: UpdateNow = {
    update: row.update?.body,
    time: row.update?.time ?? 0,
    running: row.version,
    isAwake,
    asked: mine.at(-1),
    now: view.now,
  };
  const ask: BoxUpdateView['ask'] = (args) => {
    // What became of an earlier one says nothing of this one.
    for (const { id } of mine) connection.dismiss(id);
    connection.command('box.update', box, args);
  };
  const isDue =
    isOpen &&
    isAwake &&
    // Before it the app does not know what the box has said already.
    state === 'ready' &&
    now.asked === undefined &&
    !updateText.isUnderWay(now) &&
    updateText.isStale(now);
  useEffect(() => {
    if (isDue) connection.command('box.update', box, { look: true });
  }, [isDue, connection, box]);
  return { now, ask };
};
