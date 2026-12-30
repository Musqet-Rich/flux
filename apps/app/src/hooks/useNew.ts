import { useEffect } from 'react';

import { boxAccounts } from '../new/box-accounts.ts';
import type { BoxChoice } from '../new/box-choices.ts';
import { boxChoices } from '../new/box-choices.ts';
import { folderText } from '../new/folder-text.ts';
import type { Starting } from '../new/new-session.ts';
import { whoPaysNew } from '../new/who-pays-new.ts';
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
  pays: ReturnType<typeof whoPaysNew>;
  starting: Starting;
  // What is written is on its way.
  isStill: boolean;
  isUp: boolean;
  start: () => void;
}

const waiting: ReturnType<typeof whoPaysNew> = [
  { text: 'Waiting for your box to say who pays.', costs: false },
];

// In place of who pays, as nothing there could cost anything yet.
const noneText = (box: string): ReturnType<typeof whoPaysNew> => [
  {
    text: `${box} has no coding tool that Flux can run, so a session waits until it does.`,
    costs: false,
  },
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
  const paysAt = (one: string): ReturnType<typeof whoPaysNew> =>
    model.tool.hasNone
      ? noneText(meant?.name ?? one)
      : whoPaysNew(model.tool.meant, boxAccounts(values, one), now);
  return {
    all,
    meant,
    folder,
    repo,
    wrong,
    model,
    pays: box === undefined ? waiting : paysAt(box),
    starting,
    isStill: starting.is === 'sent' && starting.state !== 'no_answer',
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
