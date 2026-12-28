import { readFile } from 'node:fs/promises';

import { parseJson } from './parse-json.ts';
import { record } from './record.ts';

// One of Claude's settings files. Missing, unreadable or broken, it says nothing, as for Claude.
export const readSettings = async (path: string): Promise<Readonly<Record<string, unknown>>> =>
  record(parseJson(await readFile(path, 'utf8').catch(() => '')));
