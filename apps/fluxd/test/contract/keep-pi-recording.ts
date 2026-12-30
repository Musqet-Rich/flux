import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { cleanPiRecording } from './clean-pi-recording.ts';
import { privateNames } from './private-names.ts';
import { recordingFiles } from './recording-files.ts';

const fixtures = fileURLToPath(new URL('../fixtures/pi/', import.meta.url));

// Writes what tap-pi.ts wrote down, and the history beside it, as the fixtures of one scenario.
export const keepPiRecording = async (name: string, folder: string): Promise<void> => {
  const place = { folder, never: privateNames() };
  await Promise.all(
    [false, true].map(async (resumed) => {
      const from = recordingFiles(join(folder, 'tap.jsonl'), resumed);
      const to = recordingFiles(join(fixtures, `${name}.jsonl`), resumed);
      await Promise.all(
        (['said', 'history'] as const)
          .filter((part) => existsSync(from[part]))
          .map(async (part) => {
            const text = await readFile(from[part], 'utf8');
            await writeFile(to[part], cleanPiRecording(text, place));
          }),
      );
    }),
  );
};
