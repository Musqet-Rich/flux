import type { AppParts } from '../page/app-parts.ts';
import { useWatched } from './useWatched.ts';

export interface DetailsView {
  isShown: boolean;
  // In a column of its own, and not over the chat.
  isBeside: boolean;
  isBig: boolean;
  toggle: () => void;
  close: () => void;
}

// Whether the details of the open session are shown, and where.
export const useDetails = ({
  isRoomy,
  navigation,
  panel,
}: Pick<AppParts, 'isRoomy' | 'navigation' | 'panel'>): DetailsView => {
  const isBeside = useWatched(isRoomy);
  const { isOpen, isBig } = useWatched(panel);
  const isDetails = useWatched(navigation).isDetails === true;
  const isShown = isDetails || (isBeside && isOpen);
  const close = (): void => {
    if (isBeside) panel.change({ isOpen: false });
    navigation.closeDetails();
  };
  return {
    isShown,
    isBeside,
    isBig,
    toggle: () => {
      if (isShown) close();
      else if (isBeside) panel.change({ isOpen: true });
      else navigation.openDetails();
    },
    close,
  };
};
