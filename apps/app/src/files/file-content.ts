import { pictureKind } from './picture-kind.ts';

export type FileContent =
  | { is: 'picture' }
  // The text of each part. `isUtf8`: else each byte is taken for a letter, and some may be wrong.
  | { is: 'text'; texts: readonly string[]; isUtf8: boolean }
  | { is: 'other' };

const decoded = (parts: readonly Uint8Array<ArrayBuffer>[], name: string): string[] | undefined => {
  const decoder = new TextDecoder(name, { fatal: true });
  try {
    // A letter may begin in one part and end in the next, and the last part may end in the middle of
    // one, if there is more of the file.
    return parts.map((part) => decoder.decode(part, { stream: true }));
  } catch {
    return undefined;
  }
};

// What can be shown of a file, by what is in it: its name is only a claim. SVG and HTML are text like
// any other, and so never run.
export const fileContent = (parts: readonly Uint8Array<ArrayBuffer>[]): FileContent => {
  const [first] = parts;
  if (first !== undefined && pictureKind(first) !== undefined) return { is: 'picture' };
  // No text has it.
  if (parts.some((part) => part.includes(0))) return { is: 'other' };
  const texts = decoded(parts, 'utf-8');
  if (texts !== undefined) return { is: 'text', texts, isUtf8: true };
  const letters = decoded(parts, 'windows-1252');
  return letters === undefined ? { is: 'other' } : { is: 'text', texts: letters, isUtf8: false };
};
