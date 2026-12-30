import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { KeptText } from './kept-text.ts';

export interface SharedPlace {
  box: string;
  path: string;
  version?: string | undefined;
}

// One that is shown in place of all that is in its tab.
export interface FileInPanel {
  session: string;
  tab: string;
  path: string;
  // Its old name, if it has another.
  was?: string | undefined;
  // Of one that the agent gave the person: its id, and what the agent says of it. `path` is its name.
  id?: string | undefined;
  note?: string | undefined;
  // Where that one is: the box, the path in the folder that this box shares with all its sessions, and
  // the version that was given. Nobody has it any more if it says nothing.
  shared?: SharedPlace | undefined;
  // In bytes, if it is known.
  size?: number | undefined;
}

export interface PanelState {
  // Beside the chat, where there is room for it. Elsewhere the address says whether it is open.
  isOpen: boolean;
  // Over the chat and not beside it.
  isBig: boolean;
  // The id of the tab that was chosen last, and the folds that are open. The same for every session.
  tab: string | undefined;
  folds: readonly string[];
  // The one that was opened last. It stays when it is shut, so that the way back leads to it.
  file: FileInPanel | undefined;
  // Beside the chat. Elsewhere the address says whether it is open.
  isFileShut: boolean;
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
    file: undefined,
    isFileShut: true,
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
