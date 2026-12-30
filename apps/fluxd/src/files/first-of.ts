import { folderFiles } from '@flux/protocol';

import type { PathBytes } from '../changes/path-text.ts';

export interface Named {
  readonly name: PathBytes;
  readonly text: string;
  readonly isFolder: boolean;
}

const byText = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);

// Folders first, and then as people look for a name, whatever its capitals are.
const inOrder = (a: Named, b: Named): number =>
  Number(b.isFolder) - Number(a.isFolder) ||
  byText(a.text.toLowerCase(), b.text.toLowerCase()) ||
  byText(a.text, b.text);

// The first that a list has room for, without the ignored ones, and whether there are more.
export const firstOf = (
  names: readonly Named[],
  ignored: ReadonlySet<PathBytes>,
): { first: Named[]; isCut: boolean } => {
  const kept = names.filter(({ name }) => !ignored.has(name)).toSorted((a, b) => inOrder(a, b));
  const most = folderFiles.limits.names;
  return { first: kept.slice(0, most), isCut: kept.length > most };
};
