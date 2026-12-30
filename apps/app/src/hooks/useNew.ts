import { useEffect } from 'react';

import { boxAccounts } from '../new/box-accounts.ts';
import type { BoxChoice } from '../new/box-choices.ts';
import { boxChoices } from '../new/box-choices.ts';
import { folderText } from '../new/folder-text.ts';
import type { Starting } from '../new/new-session.ts';
import type { PaysLine } from '../new/who-pays-text.ts';
import { whoPaysText } from '../new/who-pays-text.ts';
import type { AppParts } from '../page/app-parts.ts';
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
  pays: readonly PaysLine[];
  starting: Starting;
  // What is written is on its way.
  isStill: boolean;
  isUp: boolean;
  start: () => void;
}

const waiting: readonly PaysLine[] = [
  { text: 'Waiting for your box to say which Claude sign-in it uses.', costs: false },
];

// What the screen for a new session shows.
export const useNew = (
  { connection, fresh }: Pick<AppParts, 'connection' | 'fresh'>,
  now: number,
): NewView => {
  const { state, values } = useWatched(connection.values);
  const { boxes } = useWatched(connection.boxes);
  const starting = useWatched(fresh.starting);
  const folder = useWatched(fresh.folder);
  const isUp = useWatched(connection).state === 'ready';
  const chosen = useWatched(fresh.box);
  const { all, meant } = boxChoices(boxes, values, chosen);
  const isRepoChosen = useWatched(fresh.repo).is !== 'none';
  const isBegun = useWatched(fresh.draft).trim() !== '' || folder.trim() !== '' || isRepoChosen;
  const first = meant?.box;
  // What is written is for the box that was on the screen. Without this, another one would take its
  // place as soon as the line comes back at that one.
  useEffect(() => {
    if (isBegun && chosen === null && first !== undefined) fresh.box.set(first);
  }, [fresh, isBegun, chosen, first]);
  const model = useNewModel({ connection, fresh }, meant);
  const repo = useNewRepo({ connection, fresh }, meant);
  const wrong = repo.chosen.choice.is === 'none' ? folderText(folder) : repo.wrong;
  // Without all that the box has said, nobody can see who pays.
  const isKnown = state === 'ready' || state === 'catching_up';
  const box = isKnown ? meant?.box : undefined;
  return {
    all,
    meant,
    folder,
    repo,
    wrong,
    model,
    pays: box === undefined ? waiting : whoPaysText(boxAccounts(values, box), now),
    starting,
    isStill: starting.is === 'sent' && starting.state !== 'no_answer',
    isUp,
    start: () => {
      if (box !== undefined && wrong === undefined) fresh.start(box, model.choice, repo.repo);
    },
  };
};
