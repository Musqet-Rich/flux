import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// The record a self-update leaves for the daemon it restarts into (ADR 0042 §§ 12, 20): written
// as the old daemon stops to swap itself, read and removed by the first start after it. Only a
// marker written in the 5 minutes before that start counts, so a crash-looping release followed
// by a manual start is not taken for a self-update. After a self-update, held writes are
// delivered; after any other start they are dropped.

const file = 'self-update';
const freshMs = 5 * 60_000;

const write = (dataDir: string, now: Date): void => {
  writeFileSync(join(dataDir, file), now.toISOString());
};

const consume = (dataDir: string, now: Date): boolean => {
  const path = join(dataDir, file);
  let written: number;
  try {
    written = Date.parse(readFileSync(path, 'utf8').trim());
  } catch {
    return false;
  }
  rmSync(path, { force: true });
  const age = now.getTime() - written;
  return Number.isFinite(age) && age >= 0 && age <= freshMs;
};

export const selfUpdateMarker: { write: typeof write; consume: typeof consume } = {
  write,
  consume,
};
