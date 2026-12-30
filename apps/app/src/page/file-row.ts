import type { FileInPanel } from './panel.ts';

// By which a file is found again in the lists of the tab Files: one that was given to the person, one in
// the shared folder, and one in the folder of the session may all have the same path. No path begins
// with `//`.
export const fileRow = ({
  id,
  path,
  shared,
}: Pick<FileInPanel, 'id' | 'path' | 'shared'>): string =>
  id ?? (shared === undefined ? path : `//${path}`);
