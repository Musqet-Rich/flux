#!/usr/bin/env node
// A stand-in for the `claude` binary that replays a captured stream-json fixture: each user
// message on stdin plays the next turn (fixture lines up to and including a `result`), and
// end of stdin ends the process. Flags are accepted and ignored so the real spawn args work.
// FLUX_FAKE_FIXTURE names the fixture; FLUX_FAKE_EXIT_AFTER_TURNS makes it die early;
// FLUX_FAKE_ARGS_FILE records the spawn args for the spawn test, and FLUX_FAKE_SETTINGS_FILE keeps a
// copy of the `--settings` file, which is gone once the process ends.
// For the nudge sequence (ADR 0042 § 20): FLUX_FAKE_BY_KIND plays the fixture's `/compact` turns
// (those with no model call) for `/compact` inputs and its other turns for the rest, each in
// order; FLUX_FAKE_INPUTS_FILE appends each input's text as a JSON line; FLUX_FAKE_HANG_PREFIX
// leaves an input starting with it (or with any of several, `|` between) unanswered; FLUX_FAKE_EXIT_PREFIX crashes (exit 1) on an input
// starting with it; FLUX_FAKE_QUEUE_PREFIX leaves an input starting with it unanswered until the
// next input comes, then plays both, as Claude runs a write queued behind a turn;
// FLUX_FAKE_SELF_TURNS plays that many more turns unprompted after the first, as a background
// task's notification would; FLUX_FAKE_STEP_FILE names a file whose lines, as a test appends them,
// play the fixture's first `/compact`-kind turn unprompted: `open` all of it but its `result`,
// `close` the `result`, so a test controls when a harness-started turn opens and ends.
// FLUX_FAKE_FOLD_PREFIX stops each turn before its second replayed write (`isReplay`) until an
// input starting with it comes, then plays the rest, as Claude folds a write sent mid-turn into
// the running turn (fixture queued-mid-turn). FLUX_FAKE_BACKGROUND_FILE, once per file, backgrounds
// a job in a session of its own from a process that exits at once, as `npm run dev &` from a
// Claude shell, and writes the job's pid there: it is reparented to pid 1, outside the agent's
// process group, and keeps the agent's environment.
// Node 24 runs this .ts directly (type stripping), so it needs no build step.
import { appendFileSync, existsSync, readFileSync, watch, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline';

const settingsFile = process.env['FLUX_FAKE_SETTINGS_FILE'];
if (settingsFile !== undefined) {
  const given = process.argv[process.argv.indexOf('--settings') + 1] ?? '';
  writeFileSync(settingsFile, readFileSync(given, 'utf8'));
}

const argsFile = process.env['FLUX_FAKE_ARGS_FILE'];
if (argsFile !== undefined) writeFileSync(argsFile, JSON.stringify(process.argv.slice(2)));

const backgroundFile = process.env['FLUX_FAKE_BACKGROUND_FILE'];
if (backgroundFile !== undefined && !existsSync(backgroundFile)) {
  const job = `const c = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { detached: true, stdio: 'ignore' }); c.unref(); console.log(c.pid);`;
  const starter = spawnSync(process.execPath, ['-e', job], { encoding: 'utf8' });
  writeFileSync(backgroundFile, starter.stdout.trim());
}

const parse = (line: string): Record<string, unknown> | null => {
  const parsed: unknown = JSON.parse(line);
  return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : null;
};

const typeOf = (line: string): unknown => parse(line)?.['type'] ?? null;

const fixture = process.env['FLUX_FAKE_FIXTURE'];
if (fixture === undefined) {
  process.stderr.write('FLUX_FAKE_FIXTURE is required\n');
  process.exit(2);
}
const lines = readFileSync(fixture, 'utf8')
  .split('\n')
  .filter((line) => line.trim() !== '');
const turns: string[][] = [];
let current: string[] = [];
for (const line of lines) {
  current.push(line);
  if (typeOf(line) === 'result') {
    turns.push(current);
    current = [];
  }
}
const byKind = process.env['FLUX_FAKE_BY_KIND'] === '1';
const isCompactTurn = (turn: string[]): boolean => !turn.some((l) => l.includes('"message_start"'));
const compactTurns = turns.filter((t) => isCompactTurn(t));
const otherTurns = turns.filter((t) => !isCompactTurn(t));
const exitAfter = Number(process.env['FLUX_FAKE_EXIT_AFTER_TURNS'] ?? Number.POSITIVE_INFINITY);
const inputsFile = process.env['FLUX_FAKE_INPUTS_FILE'];
const hangPrefixes = process.env['FLUX_FAKE_HANG_PREFIX']?.split('|') ?? [];
const exitPrefix = process.env['FLUX_FAKE_EXIT_PREFIX'];
const queuePrefix = process.env['FLUX_FAKE_QUEUE_PREFIX'];
let queued: string | null = null;
const foldPrefix = process.env['FLUX_FAKE_FOLD_PREFIX'];
// The rest of a turn stopped for a fold, played when the folded input comes.
let folding: string[] | null = null;
let selfTurns = Number(process.env['FLUX_FAKE_SELF_TURNS'] ?? 0);
let played = 0;
let playedCompact = 0;
let playedOther = 0;

const textOf = (line: string): string => {
  const message = parse(line)?.['message'];
  const content =
    typeof message === 'object' && message !== null
      ? (message as { content?: unknown }).content
      : '';
  if (typeof content === 'string') return content;
  const first = Array.isArray(content) ? (content[0] as { text?: unknown } | undefined) : undefined;
  return typeof first?.text === 'string' ? first.text : '';
};

const next = (text: string): string[] => {
  if (!byKind) return turns[played % turns.length] ?? [];
  if (text.startsWith('/compact')) return compactTurns[playedCompact++ % compactTurns.length] ?? [];
  return otherTurns[playedOther++ % otherTurns.length] ?? [];
};

const stepFile = process.env['FLUX_FAKE_STEP_FILE'];
let stepsDone = 0;
const playSteps = (path: string): void => {
  const steps = existsSync(path)
    ? readFileSync(path, 'utf8')
        .split('\n')
        .filter((s) => s !== '')
    : [];
  const turn = compactTurns[0] ?? [];
  for (; stepsDone < steps.length; stepsDone += 1) {
    const out = steps[stepsDone] === 'open' ? turn.slice(0, -1) : turn.slice(-1);
    process.stdout.write(`${out.join('\n')}\n`);
  }
};
// Watched, not polled: the directory, since the file may not exist yet.
if (stepFile !== undefined) {
  watch(dirname(stepFile), () => {
    playSteps(stepFile);
  }).unref();
}

const input = createInterface({ input: process.stdin });
input.on('line', (line) => {
  if (line.trim() === '' || typeOf(line) !== 'user') return;
  const text = textOf(line);
  if (inputsFile !== undefined) appendFileSync(inputsFile, `${JSON.stringify(text)}\n`);
  if (exitPrefix !== undefined && text.startsWith(exitPrefix)) process.exit(1);
  if (hangPrefixes.some((prefix) => text.startsWith(prefix))) return;
  if (queuePrefix !== undefined && text.startsWith(queuePrefix)) {
    queued = text;
    return;
  }
  if (folding !== null && foldPrefix !== undefined && text.startsWith(foldPrefix)) {
    process.stdout.write(`${folding.join('\n')}\n`);
    folding = null;
    return;
  }
  if (queued !== null) process.stdout.write(`${next(queued).join('\n')}\n`);
  queued = null;
  const turn = next(text);
  const replays = turn.flatMap((l, i) => (l.includes('"isReplay":true') ? [i] : []));
  const stop = foldPrefix === undefined ? undefined : replays[1];
  if (stop !== undefined) folding = turn.slice(stop);
  process.stdout.write(`${turn.slice(0, stop).join('\n')}\n`);
  played += 1;
  for (; selfTurns > 0; selfTurns -= 1) process.stdout.write(`${next('').join('\n')}\n`);
  if (played >= exitAfter) process.exit(1);
});
input.on('close', () => {
  process.exit(0);
});
