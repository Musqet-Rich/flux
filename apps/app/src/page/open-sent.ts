import type { SentFile } from '@flux/protocol';

import type { AppParts } from './app-parts.ts';

// Opens a file that the agent gave the person, in the details of its session. Over the chat, the way
// back leads from it to all files, and from there to the chat.
export const openSent = (
  { isRoomy, navigation, panel }: Pick<AppParts, 'isRoomy' | 'navigation' | 'panel'>,
  session: string,
  { id, name, note, size, path, version }: SentFile,
  // The one that has it.
  box: string,
): void => {
  const shared =
    typeof path === 'string' ? { box, path, version: version ?? undefined } : undefined;
  const file = { session, tab: 'files', path: name, id, note: note ?? undefined, shared, size };
  panel.change({ tab: 'files', file, isFileShut: false, isOpen: true });
  if (isRoomy.now()) return;
  navigation.openDetails();
  navigation.openFile();
};
