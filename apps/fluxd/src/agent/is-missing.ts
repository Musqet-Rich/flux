import { record } from './record.ts';

// Whether an error says that a file or folder is not there. Any other error says nothing about
// what is there, and must never pass for "nothing".
export const isMissing = (error: unknown): boolean => {
  const { code } = record(error);
  // ENOTDIR: a file where a folder on the way to it should be.
  return code === 'ENOENT' || code === 'ENOTDIR';
};
