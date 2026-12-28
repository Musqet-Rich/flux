// Run by a test, with few file handles allowed: takes them all, then starts a program.
import { openSync, writeSync } from 'node:fs';

import { claudeProcess } from '../src/agent/claude/claude-process.ts';

const takeAll = (): void => {
  try {
    for (;;) openSync('/dev/null', 'r');
  } catch {
    // None left.
  }
};

takeAll();
const process = claudeProcess({
  program: '/bin/cat',
  args: [],
  folder: '/',
  env: {},
  onMessage: () => {},
  log: () => {},
});
writeSync(1, `${await process.gone}\n`);
await process.end();
setImmediate(() => {
  writeSync(1, 'still here\n');
});
