import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

import { parseJson } from '../parse-json.ts';
import { record } from '../record.ts';

// What the first line of a history says of it. Nothing, if it has none that can be read.
export const headerOfHistory = async (path: string): Promise<Readonly<Record<string, unknown>>> => {
  const lines = createInterface({ input: createReadStream(path) });
  try {
    for await (const line of lines) return record(parseJson(line));
    return {};
  } finally {
    lines.close();
  }
};
