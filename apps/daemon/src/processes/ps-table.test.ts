import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { psTable } from './ps-table.ts';

// The process table's parse against `ps` output captured while two real Claude sessions ran
// (fixtures/ps/capture-ps.mjs), and one real sample of this box's table.

const dir = join(import.meta.dirname, '../../test/fixtures/ps');
const read = (name: string): string => readFileSync(join(dir, name), 'utf8');
const listing = read('two-sessions.listing.txt');
const environ = read('two-sessions.environ.txt');
const meta: unknown = JSON.parse(read('two-sessions.meta.json'));
const { sessions, agents, jobs } = meta as {
  sessions: { a: string; b: string };
  agents: { a: number; b: number };
  jobs: { a: string };
};

const rows = psTable.parseListing(listing);
const markers = psTable.parseEnviron(environ, rows);
const row = (needle: string) => rows.filter((r) => r.command.includes(needle));

test('every captured row parses, its command line whole', () => {
  expect(rows).toHaveLength(listing.trim().split('\n').length);
  const [job] = row('120000');
  expect(job).toMatchObject({ ppid: 1, command: `node -e ${jobs.a}` });
  expect(job?.pgid).not.toBe(job?.pid);
  expect(job?.lstart).toMatch(/^[A-Z][a-z]{2} [A-Z][a-z]{2} +\d{1,2} \d{2}:\d{2}:\d{2} \d{4}$/u);
});

test("each session's marker is read from the environment, never from the command line", () => {
  expect(markers.get(agents.a)).toBe(sessions.a);
  expect(markers.get(agents.b)).toBe(sessions.b);
  expect(row('120000').map((r) => markers.get(r.pid))).toEqual([sessions.a]);
  expect(row('120001').map((r) => markers.get(r.pid))).toEqual([sessions.b]);
  // The Flux MCP servers carry it too; the unmarked job does not.
  expect(row('flux-mcp').map((r) => markers.get(r.pid))).toEqual([sessions.a, sessions.b]);
  expect(row('120002').map((r) => markers.get(r.pid))).toEqual([undefined]);
  // A platform binary's environment is not readable on macOS: the shells and sleeps show none.
  const unread = [...rows.filter((r) => r.command === 'sleep 45'), ...row('/bin/zsh -c')];
  expect(unread).toHaveLength(4);
  expect(unread.map((r) => markers.get(r.pid))).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
});

test('a command line that names the variable is not taken for the environment', () => {
  const fake = [{ pid: 7, ppid: 1, pgid: 7, lstart: '', command: 'env FLUX_SESSION=x run' }];
  expect(psTable.parseEnviron('7 env FLUX_SESSION=x run\n', fake).size).toBe(0);
  expect(psTable.parseEnviron('7 env FLUX_SESSION=x run FLUX_SESSION=y\n', fake).get(7)).toBe('y');
  // The command line changed between the two calls: skipped.
  expect(psTable.parseEnviron('7 other FLUX_SESSION=y\n', fake).size).toBe(0);
  expect(psTable.parseEnviron('8 x FLUX_SESSION=y\nnot a row\n', fake).size).toBe(0);
});

test('the start time reads as local time', () => {
  const at = new Date(psTable.startedAt('Mon Dec  1 05:41:09 2026'));
  expect([at.getFullYear(), at.getMonth(), at.getDate()]).toEqual([2026, 11, 1]);
  expect([at.getHours(), at.getMinutes(), at.getSeconds()]).toEqual([5, 41, 9]);
  expect(psTable.startedAt('not a time')).toBe('');
});

test("a real sample finds a child's marker and start time on this box", async () => {
  // Kept alive by its open stdin until the kill below.
  const child = spawn(process.execPath, ['-e', 'process.stdin.resume()'], {
    env: { ...process.env, FLUX_SESSION: 'sample-test' },
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  try {
    await once(child, 'spawn');
    const sample = await psTable.sample();
    const found = sample.rows.find((r) => r.pid === child.pid);
    expect(found).toMatchObject({ ppid: process.pid });
    expect(psTable.startedAt(String(found?.lstart))).not.toBe('');
    expect(sample.markers.get(Number(child.pid))).toBe('sample-test');
    expect((await psTable.listing()).some((r) => r.pid === child.pid)).toBe(true);
  } finally {
    child.kill('SIGKILL');
  }
});
