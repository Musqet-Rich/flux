import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { KeptText } from './kept-text.ts';

export interface PanelState {
  // Beside the chat, where there is room for it. Elsewhere the address says whether it is open.
  isOpen: boolean;
  // Over the chat and not beside it.
  isBig: boolean;
  // The id of the tab that was chosen last, and the folds that are open. The same for every session.
  tab: string | undefined;
  folds: readonly string[];
}

export interface Panel extends Watched<PanelState> {
  change: (part: Partial<PanelState>) => void;
}

// The panel with the details of a session. This device keeps whether it is open and how wide.
export const panel = (kept: KeptText): Panel => {
  const before = (kept.now() ?? '').split(' ');
  const state = watched<PanelState>({
    isOpen: !before.includes('closed'),
    isBig: before.includes('big'),
    tab: undefined,
    folds: [],
  });
  return {
    now: state.now,
    watch: state.watch,
    change: (part) => {
      const next = { ...state.now(), ...part };
      kept.set(`${next.isOpen ? 'open' : 'closed'} ${next.isBig ? 'big' : 'small'}`);
      state.set(next);
    },
  };
};
