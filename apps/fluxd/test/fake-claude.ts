#!/usr/bin/env node
// Stands in for the installed program in the tests of how fluxd starts and ends it. It says how it
// was started, then does what each line it is sent asks for.
import { spawn } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';

const say = (message: object): void => {
  process.stdout.write(`${JSON.stringify(message)}\n`);
};

const args = process.argv.slice(2);
const path = args.find((arg) => arg.startsWith('--settings='))?.slice('--settings='.length);
say({
  type: 'started',
  args,
  env: process.env,
  folder: process.cwd(),
  ...(path !== undefined && {
    settings: JSON.parse(readFileSync(path, 'utf8')) as unknown,
    mode: statSync(path).mode % 0o1000,
  }),
});

const acts: Record<string, (text: string) => void> = {
  raw: (text) => {
    process.stdout.write(text);
  },
  exit: (text) => {
    process.exit(Number(text));
  },
  // Goes on for ever, whatever it is told.
  'ignore-term': () => {
    process.on('SIGTERM', () => {
      say({ type: 'term-ignored' });
    });
    say({ type: 'ignoring' });
  },
  // Leaves a command behind that holds the output open.
  'leave-child': () => {
    const child = spawn('sleep', ['30'], { stdio: ['ignore', 'inherit', 'ignore'] });
    say({ type: 'left', pid: child.pid });
  },
};

createInterface({ input: process.stdin }).on('line', (line) => {
  const { act, text } = JSON.parse(line) as { act: string; text: string };
  acts[act]?.(text);
});
