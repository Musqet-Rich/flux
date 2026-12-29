#!/usr/bin/env node
// Stands between fluxd and the real program, and writes down every line that goes by.
import { spawn } from 'node:child_process';
import { appendFileSync, copyFileSync, globSync } from 'node:fs';
import { join } from 'node:path';

import { lineSplitter } from '../../src/agent/claude/line-splitter.ts';
import { recordingFiles } from './recording-files.ts';

const { TAP_PROGRAM = '', TAP_FILE = '', ...env } = process.env;
const resumed = process.argv.some((arg) => arg.startsWith('--resume='));
const { said, history } = recordingFiles(TAP_FILE, resumed);
const child = spawn(TAP_PROGRAM, process.argv.slice(2), {
  env,
  stdio: ['pipe', 'pipe', 'inherit'],
});

const writeDown = (dir: 'in' | 'out'): ((chunk: string) => void) => {
  const lines = lineSplitter(
    Infinity,
    (line) => {
      appendFileSync(said, `${JSON.stringify({ dir, line: JSON.parse(line) as unknown })}\n`);
    },
    () => {},
  );
  return lines.push;
};

// Not when it is only asked who is signed in, as that is no session.
if (!process.argv.includes('auth')) {
  process.stdin.setEncoding('utf8').on('data', writeDown('in'));
  child.stdout.setEncoding('utf8').on('data', writeDown('out'));
}
process.stdin.pipe(child.stdin);
child.stdout.pipe(process.stdout);
process.on('SIGTERM', () => {
  child.kill('SIGTERM');
});
child.on('exit', (code) => {
  // The session's own file, and not those of its subagents.
  const [kept] = globSync(join(env['CLAUDE_CONFIG_DIR'] ?? '', 'projects', '*', '*.jsonl'));
  if (kept !== undefined) copyFileSync(kept, history);
  process.exitCode = code ?? 1;
  process.stdin.destroy();
});
