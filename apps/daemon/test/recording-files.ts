import { readdirSync } from 'node:fs';
import { join } from 'node:path';

// Every file under a fixtures directory, recursively, sorted so runs are reproducible. With
// `recordingsOnly` it keeps the captured output (`.jsonl`, `.json`, `.txt`) and drops the
// capture scripts and READMEs that sit beside it.

const recording = /\.(?:jsonl|json|txt)$/u;

export const recordingFiles = (dir: string, recordingsOnly: boolean): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => !recordingsOnly || recording.test(path))
    .toSorted();
