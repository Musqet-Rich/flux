#!/usr/bin/env node
// Stands between fluxd and the real Pi, and writes down every line that goes by. Pi runs in a box of
// macOS that lets it reach the Ollama on this computer and nothing else, and keeps it from looking at
// any real sign-in. So a recording can neither use nor show one, whatever Pi does.
import { spawn } from 'node:child_process';
import { appendFileSync, copyFileSync, globSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { lineSplitter } from '../../src/agent/line-splitter.ts';
import { recordingFiles } from './recording-files.ts';

const { TAP_PROGRAM = '', TAP_FILE = '', ...env } = process.env;
const args = process.argv.slice(2);
const home = homedir();
const hidden = ['.pi', '.claude', '.codex', '.aws', '.ssh', '.config', 'Library/Keychains'];
const rules = [
  '(version 1)(allow default)',
  '(deny network-outbound (remote ip))',
  '(allow network-outbound (remote ip "localhost:11434"))',
  ...hidden.map((name) => `(deny file-read* file-write* (subpath "${join(home, name)}"))`),
].join('');
const { said, history } = recordingFiles(TAP_FILE, args.includes('--fork'));
const child = spawn('/usr/bin/sandbox-exec', ['-p', rules, TAP_PROGRAM, ...args], {
  env,
  stdio: ['pipe', 'pipe', 'inherit'],
});
// The one that a scenario kills: `sandbox-exec` becomes Pi.
writeFileSync(`${TAP_FILE}.pid`, String(child.pid));

const writeDown = (dir: 'in' | 'out'): ((chunk: string) => void) =>
  lineSplitter(
    Infinity,
    (line) => {
      appendFileSync(said, `${JSON.stringify({ dir, line: JSON.parse(line) as unknown })}\n`);
    },
    () => {},
  ).push;

process.stdin.setEncoding('utf8').on('data', writeDown('in'));
child.stdout.setEncoding('utf8').on('data', writeDown('out'));
process.stdin.pipe(child.stdin);
child.stdout.pipe(process.stdout);
process.on('SIGTERM', () => {
  child.kill('SIGTERM');
});
child.on('exit', (code, signal) => {
  const folder = args[args.indexOf('--session-dir') + 1] ?? '';
  const last = globSync(join(folder, '*.jsonl')).toSorted().at(-1);
  if (last !== undefined) copyFileSync(last, history);
  // As fluxd sees the real one end.
  if (signal !== null) process.kill(process.pid, signal);
  process.exitCode = code ?? 1;
  process.stdin.destroy();
});
