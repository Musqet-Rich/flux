#!/usr/bin/env node
// Plays a recording back in place of the real Pi. It says a line only once it was sent all that came
// before that line, and ends at once when it is sent something else than was recorded.
import { copyFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { isDeepStrictEqual } from 'node:util';

import { readRows } from './read-rows.ts';
import { recordingFiles } from './recording-files.ts';

const { TAP_FILE = '', REPLAY_FILE = '' } = process.env;
const args = process.argv.slice(2);
const after = (name: string): string => args[args.indexOf(name) + 1] ?? '';
const isResumed = args.includes('--fork');
const files = recordingFiles(REPLAY_FILE, isResumed);
const rows = readRows(files.said);
writeFileSync(`${TAP_FILE}.pid`, String(process.pid));

// What the real one had written down by the time it was gone. The names go by the time.
const name = `${isResumed ? '2' : '1'}_made-up.jsonl`;
if (existsSync(files.history)) copyFileSync(files.history, join(after('--session-dir'), name));

const goOn = (): void => {
  while (rows[0]?.dir === 'out') process.stdout.write(`${JSON.stringify(rows.shift()?.line)}\n`);
};

goOn();
createInterface({ input: process.stdin }).on('line', (text) => {
  if (!isDeepStrictEqual(JSON.parse(text), rows.shift()?.line)) process.exit(9);
  goOn();
});
