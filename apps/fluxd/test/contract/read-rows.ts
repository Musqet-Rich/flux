import { readFileSync } from 'node:fs';

export interface Row {
  readonly dir: 'in' | 'out';
  readonly line: Readonly<Record<string, unknown>>;
}

// The lines of a recording, in order.
export const readRows = (path: string): Row[] =>
  readFileSync(path, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Row);
