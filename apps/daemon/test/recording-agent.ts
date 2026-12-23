#!/usr/bin/env node
// A stand-in for any harness's binary that says nothing and records what it was sent: its
// arguments, then each stdin line, one JSON string a line, to FLUX_FAKE_INPUTS_FILE. End of
// stdin ends the process.
import { appendFileSync } from 'node:fs';

import { splitLines } from '../src/split-lines.ts';

const file = process.env['FLUX_FAKE_INPUTS_FILE'];
if (file === undefined) {
  process.stderr.write('FLUX_FAKE_INPUTS_FILE is required\n');
  process.exit(2);
}
const record = (text: string): void => {
  appendFileSync(file, `${JSON.stringify(text)}\n`);
};
for (const arg of process.argv.slice(2)) record(arg);
const lines = splitLines(record);
process.stdin.on('data', lines.write);
process.stdin.on('end', () => {
  lines.end();
  process.exit(0);
});
