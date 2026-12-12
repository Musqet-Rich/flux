#!/usr/bin/env node
// A stand-in agent that writes every stdin line back to stdout unchanged, so a test can see
// exactly what the daemon sends an agent (the shape of a message with image blocks, say). Lines
// end at a newline only (split-lines.ts), so a raw U+2028 inside one comes back in it.
// Flags are accepted and ignored; end of stdin ends the process.
import { splitLines } from '../src/split-lines.ts';

const lines = splitLines((line) => {
  process.stdout.write(`${line}\n`);
});
process.stdin.on('data', lines.write);
process.stdin.on('end', () => {
  lines.end();
  process.exit(0);
});
