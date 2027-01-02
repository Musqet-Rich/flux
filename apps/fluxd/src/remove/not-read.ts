import { errorCode } from '../error-code.ts';

// What the system says against a look at something, with the path that it is about. Nothing if the error is not
// from the system.
export const notRead = (error: unknown): string | undefined => {
  const code = errorCode(error);
  if (code === undefined) return undefined;
  const path = error instanceof Error && 'path' in error ? String(error.path) : 'something in it';
  return `${path} could not be read (${code}).`;
};
