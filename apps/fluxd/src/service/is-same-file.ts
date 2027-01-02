import { statSync } from 'node:fs';

// Whether two paths lead to one file, also by a link.
export const isSameFile = (one: string, other: string): boolean => {
  if (one === other) return true;
  const [a, b] = [one, other].map((path) => statSync(path, { throwIfNoEntry: false }));
  return a !== undefined && b !== undefined && a.ino === b.ino && a.dev === b.dev;
};
