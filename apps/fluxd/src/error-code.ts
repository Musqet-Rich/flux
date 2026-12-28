// The code of an error from the system, such as ENOSPC: what went wrong, without its text. None if
// it is not from the system.
export const errorCode = (error: unknown): string | undefined =>
  error instanceof Error && 'code' in error && typeof error.code === 'string'
    ? error.code
    : undefined;
