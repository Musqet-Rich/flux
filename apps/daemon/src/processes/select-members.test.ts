import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import type { PsRow } from './ps-table.ts';
import { psTable } from './ps-table.ts';
import { selectMembers } from './select-members.ts';

// Which captured processes are each session's (fixtures/ps/capture-ps.mjs: two real Claude
// sessions, each with a job backgrounded with `nohup … &` and a foreground `sleep`, with the
// capture script as their daemon).

const dir = join(import.meta.dirname, '../../test/fixtures/ps');
const read = (name: string): string => readFileSync(join(dir, name), 'utf8');
const meta: unknown = JSON.parse(read('two-sessions.meta.json'));
const { sessions, daemonPid, fluxEntry, jobs } = meta as {
  sessions: { a: string; b: string };
  jobs: { a: string; b: string };
  daemonPid: number;
  fluxEntry: string;
};
// One session's members, none for a session that has none.
const membersOf = (all: Map<string, PsRow[]>, session: string | undefined): PsRow[] =>
  all.get(String(session)) ?? [];

const rows = psTable.parseListing(read('two-sessions.listing.txt'));
const sample = { rows, markers: psTable.parseEnviron(read('two-sessions.environ.txt'), rows) };

test("a job reparented to pid 1 in its own group is its session's, with the agent's shell and sleep", () => {
  const all = selectMembers({
    sample,
    sessions: new Set([sessions.a, sessions.b]),
    daemonPid,
    fluxEntry,
  });
  for (const [session, job] of [
    [sessions.a, `node -e ${jobs.a}`],
    [sessions.b, `node -e ${jobs.b}`],
  ]) {
    const listed = membersOf(all, session);
    expect(listed.map((r) => r.command.split(' ')[0])).toEqual(['node', '/bin/zsh', 'sleep']);
    expect(listed[0]).toMatchObject({ ppid: 1, command: job });
  }
});

test('no process of another session, nor the agent, its Flux MCP server or an unmarked orphan, is listed', () => {
  const all = selectMembers({
    sample,
    sessions: new Set([sessions.a, sessions.b]),
    daemonPid,
    fluxEntry,
  });
  const listed = [...all.values()].flat();
  expect(listed).toHaveLength(6);
  expect(listed.some((r) => r.ppid === daemonPid)).toBe(false);
  expect(listed.some((r) => r.command.includes(fluxEntry))).toBe(false);
  expect(listed.some((r) => r.command.includes('120002'))).toBe(false);
  expect(listed.some((r) => r.pid === 1)).toBe(false);
  // A session not live owns nothing, and the other's processes do not move to it.
  const onlyA = selectMembers({ sample, sessions: new Set([sessions.a]), daemonPid, fluxEntry });
  expect([...onlyA.keys()]).toEqual([sessions.a]);
  expect(onlyA.get(sessions.a)).toEqual(all.get(sessions.a));
});

test('an unmarked child of a marked process is its session; a marked child is its own', () => {
  const at = 'Mon Dec 21 05:00:00 2026';
  const tree = [
    { pid: 10, ppid: 1, pgid: 10, lstart: at, command: 'npm run dev' },
    { pid: 11, ppid: 10, pgid: 10, lstart: at, command: 'sh -c vite' },
    { pid: 12, ppid: 11, pgid: 10, lstart: at, command: 'vite' },
    { pid: 13, ppid: 10, pgid: 10, lstart: at, command: 'other' },
    { pid: 14, ppid: 13, pgid: 10, lstart: at, command: 'under other' },
  ];
  const markers = new Map([
    [10, 'a'],
    [12, 'a'],
    [13, 'b'],
  ]);
  const found = selectMembers({
    sample: { rows: tree, markers },
    sessions: new Set(['a', 'b']),
    daemonPid: 99,
    fluxEntry: '/flux-mcp.mjs',
  });
  expect(found.get('a')?.map((r) => r.pid)).toEqual([10, 11, 12]);
  expect(found.get('b')?.map((r) => r.pid)).toEqual([13, 14]);
});
