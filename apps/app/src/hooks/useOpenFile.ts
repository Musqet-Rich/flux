import type { AppParts } from '../page/app-parts.ts';
import { fileRow } from '../page/file-row.ts';
import type { FileInPanel } from '../page/panel.ts';
import { useWatched } from './useWatched.ts';

type Where = Pick<FileInPanel, 'session' | 'tab'>;
export type NamedFile = Omit<FileInPanel, 'session' | 'tab'>;

export interface OpenInPanel {
  // The one that is open, and the one that was opened last in this session.
  now: NamedFile | undefined;
  last: NamedFile | undefined;
  // By which that one is found again in the lists.
  row: string | undefined;
  open: (file: NamedFile) => void;
  close: () => void;
  // There is room for the rest beside it, so it need not take its place.
  isWide: boolean;
}

// Which file a tab of the details shows. Where they are over the chat, the back gesture of a phone
// leads from it to the rest of the tab.
export const useOpenFile = (
  { isRoomy, navigation, panel }: Pick<AppParts, 'isRoomy' | 'navigation' | 'panel'>,
  { session, tab }: Where,
): OpenInPanel => {
  const isBeside = useWatched(isRoomy);
  const { isFile } = useWatched(navigation);
  const { file, isBig, isFileShut } = useWatched(panel);
  const last = file?.session === session && file.tab === tab ? file : undefined;
  const isOpen = isBeside ? !isFileShut : isFile === true;
  return {
    now: isOpen ? last : undefined,
    last,
    row: last && fileRow(last),
    open: ({ path, was, id, note, shared, size }) => {
      const next = { session, tab, path, was, id, note, shared, size };
      panel.change({ file: next, isFileShut: false });
      if (!isBeside) navigation.openFile();
    },
    close: () => {
      panel.change({ isFileShut: true });
      navigation.closeFile();
    },
    isWide: isBeside && isBig,
  };
};
