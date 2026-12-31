const before = 'stuck:';

// Under which name the file keeps a manager that gets nothing. No session is called so.
const of = (manager: string): string => `${before}${manager}`;

// Nothing if it is about something else.
const managerOf = (key: string): string | undefined =>
  key.startsWith(before) ? key.slice(before.length) : undefined;

export const stuckKey = { of, managerOf };
