import type { FileKind } from '../src/files/file-kind.ts';
import { fileDrawings } from '../src/ui/file-drawings.ts';

// Which drawing of a file stands in this, right before the name.
export const fileIconIn = (element: Element | null): FileKind | undefined => {
  const icon = element?.querySelector('.icon-file');
  if (icon?.nextElementSibling?.matches('.grow, .chip-text') !== true) return undefined;
  const drawn = icon.querySelector('path')?.getAttribute('d');
  return (Object.keys(fileDrawings) as FileKind[]).find((kind) => fileDrawings[kind] === drawn);
};
