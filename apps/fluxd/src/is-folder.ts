import { statSync } from 'node:fs';

// One that cannot be looked at is no place to work in either.
export const isFolder = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};
