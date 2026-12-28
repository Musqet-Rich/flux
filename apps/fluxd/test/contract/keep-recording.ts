import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { record } from '../../src/agent/claude/record.ts';
import { cleanRecording } from './clean-recording.ts';
import { privateNames } from './private-names.ts';
import { recordingFiles } from './recording-files.ts';

const fixtures = fileURLToPath(new URL('../fixtures/claude/', import.meta.url));

const rowsOf = async (path: string): Promise<Record<string, unknown>[]> =>
  (await readFile(path, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);

const keepOne = async (name: string, folder: string, resumed: boolean): Promise<void> => {
  const from = recordingFiles(join(folder, 'tap.jsonl'), resumed);
  if (!existsSync(from.said)) return;
  const to = recordingFiles(join(fixtures, `${name}.jsonl`), resumed);
  const place = { folder, never: privateNames() };
  const [said, kept] = await Promise.all([rowsOf(from.said), rowsOf(from.history)]);
  // Only the rows that name a message. The others hold much of Claude Code's own text.
  const naming = kept.filter(
    ({ type, attachment }) =>
      ['user', 'queue-operation'].includes(String(type)) ||
      record(attachment)['type'] === 'queued_command',
  );
  const [clean, history] = [cleanRecording(said, place), cleanRecording(naming, place)];
  await Promise.all([writeFile(to.said, clean), writeFile(to.history, history)]);
};

// Writes what `tap.ts` wrote down, and the history beside it, as the fixtures of one scenario.
export const keepRecording = async (name: string, folder: string): Promise<void> => {
  await Promise.all([false, true].map((resumed) => keepOne(name, folder, resumed)));
};
