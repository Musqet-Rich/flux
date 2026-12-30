import type { Watchable } from '../connection/watched.ts';
import type { NewSession, Starting } from './new-session.ts';

type Parts = Pick<NewSession, 'folder' | 'repo' | 'box' | 'under'> & {
  starting: Watchable<Starting>;
};

// Takes away what the box refused as soon as another folder, repo, box or manager is meant.
export const dropMended = ({ folder, repo, box, under, starting }: Parts): void => {
  const look = (): void => {
    const now = starting.now();
    if (now.is !== 'refused') return;
    const isOtherFolder =
      now.code === 'not_possible' && !now.isRepo && folder.now().trim() !== now.where;
    const isOtherBox = box.now() !== null && box.now() !== now.box;
    if (isOtherFolder || isOtherBox) starting.set({ is: 'nothing' });
  };
  repo.watch(() => {
    const now = starting.now();
    const isOfRepo = now.is === 'refused' && now.isRepo && now.code === 'unsupported';
    const isNotThere = now.is === 'refused' && now.code === 'not_possible';
    if (isOfRepo || isNotThere) starting.set({ is: 'nothing' });
  });
  under.watch(() => {
    const now = starting.now();
    if (now.is === 'refused' && now.code === 'newer') starting.set({ is: 'nothing' });
  });
  folder.watch(look);
  box.watch(look);
};
