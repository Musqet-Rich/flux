import { entry, limits } from '@flux/protocol';

import type { Place } from './about.ts';
import { damage } from './damage.ts';
import { DiskFullError } from './disk-full-error.ts';
import type { LogFile } from './log-file.ts';

// Reading works on a full disk too (1-log, 3.5). The damage is then noticed again later.
const note = (file: LogFile, place: Place): void => {
  try {
    file.inOneStep(() => {
      damage(file).mark(place);
    });
  } catch (error) {
    if (!(error instanceof DiskFullError)) throw error;
  }
};

// What follows a number in a log, up to 256 KB and to the first damaged entry.
export const logPage = (file: LogFile, log: string, after: number): string[] => {
  const page: string[] = [];
  let size = 0;
  const rows = file.sql('SELECT seq, text FROM entries WHERE log = ? AND seq > ? ORDER BY seq');
  for (const row of rows.iterate(log, after)) {
    const reading = entry.read(row['text']);
    const seq = Number(row['seq']);
    if (!reading.ok || reading.value.log !== log || reading.value.seq !== seq) {
      note(file, { log, seq });
      break;
    }
    // None is larger than a page.
    size += Buffer.byteLength(reading.value.text);
    if (size > limits.entry) break;
    page.push(reading.value.text);
  }
  return page;
};
