import type { Watchable } from '../connection/watched.ts';
import type { NewSession, Starting } from './new-session.ts';

type Parts = Pick<NewSession, 'folder' | 'box'> & { starting: Watchable<Starting> };

// Takes away what the box refused as soon as another folder or another box is meant.
export const dropMended = ({ folder, box, starting }: Parts): void => {
  const look = (): void => {
    const now = starting.now();
    if (now.is !== 'refused') return;
    const isOtherFolder = now.code === 'not_possible' && folder.now().trim() !== now.folder;
    const isOtherBox = box.now() !== null && box.now() !== now.box;
    if (isOtherFolder || isOtherBox) starting.set({ is: 'nothing' });
  };
  folder.watch(look);
  box.watch(look);
};
