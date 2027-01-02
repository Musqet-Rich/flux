import { useEffect } from 'react';

import type { BoxChoice } from '../new/box-choices.ts';
import { boxChoices } from '../new/box-choices.ts';
import { folderText } from '../new/folder-text.ts';
import type { Starting } from '../new/new-session.ts';
import type { PaysThere } from '../new/who-pays-there.ts';
import { whoPaysThere } from '../new/who-pays-there.ts';
import type { AppParts } from '../page/app-parts.ts';
import { type AccountLook, useAccountLook } from './useAccountLook.ts';
import type { NewModel } from './useNewModel.ts';
import { useNewModel } from './useNewModel.ts';
import type { NewRepo } from './useNewRepo.ts';
import { useNewRepo } from './useNewRepo.ts';
import { useWatched } from './useWatched.ts';

export interface NewView {
  all: readonly BoxChoice[];
  meant: BoxChoice | undefined;
  folder: string;
  repo: NewRepo;
  // What is wrong with the folder or the repo.
  wrong: string | undefined;
  model: NewModel;
  pays: PaysThere;
  // Of the box, who is signed in there. Only while nobody is.
  look: AccountLook | undefined;
  starting: Starting;
  // What is written is on its way.
  isStill: boolean;
  // What has to come before anything can begin.
  waitsFor: string | undefined;
  isUp: boolean;
  start: () => void;
}

const waiting: PaysThere = {
  lines: [{ text: 'Waiting for your box to say who pays.', costs: false }],
  isUsual: false,
};

// What is written is for the box that was on the screen. Without this, another one would take its
// place as soon as the line comes back at that one.
const useSameBox = (fresh: AppParts['fresh'], first: string | undefined): void => {
  const folder = useWatched(fresh.folder);
  const chosen = useWatched(fresh.box);
  const isRepoChosen = useWatched(fresh.repo).is !== 'none';
  const isBegun = useWatched(fresh.draft).trim() !== '' || folder.trim() !== '' || isRepoChosen;
  useEffect(() => {
    if (isBegun && chosen === null && first !== undefined) fresh.box.set(first);
  }, [fresh, isBegun, chosen, first]);
};

// What the screen for a new session shows.
export const useNew = (
  parts: Pick<AppParts, 'connection' | 'fresh' | 'isVisible'>,
  now: number,
): NewView => {
  const { connection, fresh } = parts;
  const { state, values } = useWatched(connection.values);
  const { boxes } = useWatched(connection.boxes);
  const starting = useWatched(fresh.starting);
  const folder = useWatched(fresh.folder);
  const isUp = useWatched(connection).state === 'ready';
  const chosen = useWatched(fresh.box);
  const { all, meant } = boxChoices(boxes, values, chosen);
  useSameBox(fresh, meant?.box);
  const model = useNewModel({ connection, fresh }, meant);
  const repo = useNewRepo({ connection, fresh }, meant);
  const wrong = repo.chosen.choice.is === 'none' ? folderText(folder) : repo.wrong;
  // Without all that the box has said, nobody can see who pays.
  const box = state === 'ready' || state === 'catching_up' ? meant?.box : undefined;
  const pays =
    box === undefined
      ? waiting
      : whoPaysThere(model.tool, { box, name: meant?.name ?? box, values }, now);
  return {
    all,
    meant,
    folder,
    repo,
    wrong,
    model,
    // While the line is down, somebody may have picked another account for this box elsewhere.
    pays: { ...pays, isUsual: pays.isUsual && state === 'ready' },
    look: useAccountLook(parts, box, model.tool.meant, now),
    starting,
    isStill: starting.is === 'sent' && starting.state !== 'no_answer',
    waitsFor: box === undefined ? 'Waiting for your box' : undefined,
    isUp,
    start: () => {
      if (box === undefined || wrong !== undefined) return;
      const { under, unlessJustLost } = model.team;
      unlessJustLost(() => {
        fresh.start(box, model.choice, { repo: repo.repo, under });
      });
    },
  };
};
