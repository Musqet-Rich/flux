import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { closeChild } from './close-child.ts';
import { exitGrace } from '../test/exit-grace.ts';

// The process boundary is real: a fixture-replaying agent that leaves on stdin EOF, and one
// that ignores EOF and SIGTERM alike, as an agent blocked inside an MCP call does.

const fake = fileURLToPath(new URL('../test/fake-claude.ts', import.meta.url));
const stubborn = fileURLToPath(new URL('../test/stubborn-agent.ts', import.meta.url));
const fixture = fileURLToPath(
  new URL('../test/fixtures/claude/session-two-turns.jsonl', import.meta.url),
);

const start = (command: string) => {
  const child = spawn(command, [], {
    env: { ...process.env, FLUX_FAKE_FIXTURE: fixture },
    stdio: ['pipe', 'pipe', 'ignore'],
    detached: true,
  });
  const exited = new Promise<number | null>((resolve) => {
    child.once('exit', resolve);
  });
  // The stubborn agent's first line: its SIGTERM handler is in place from here on.
  const ready = new Promise<string>((resolve) => {
    createInterface({ input: child.stdout }).once('line', resolve);
  });
  const stages: string[] = [];
  return {
    child,
    exited,
    ready,
    stages,
    log: (stage: string) => {
      stages.push(stage);
    },
  };
};

const gone = (pid: number | undefined): boolean => {
  try {
    if (pid !== undefined) process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
};

test('an agent that leaves on stdin EOF is closed at the first stage', async () => {
  const { child, exited, stages, log } = start(fake);
  expect(await closeChild(child, exited, { ...exitGrace, log })).toBe(0);
  expect(stages).toEqual(['stdin closed']);
  expect(gone(child.pid)).toBe(true);
});

test('an agent that ignores EOF and SIGTERM is killed within the bound', async () => {
  const { child, exited, ready, stages, log } = start(stubborn);
  expect(await ready).toBe('ready');
  expect(await closeChild(child, exited, { graceMs: 100, log })).toBeNull();
  expect(stages).toEqual(['stdin closed', 'SIGTERM', 'SIGKILL']);
  expect(gone(child.pid)).toBe(true);
});

test('closing an agent that has already exited takes no stage', async () => {
  const { child, exited, stages, log } = start(fake);
  child.stdin?.end();
  await exited;
  expect(await closeChild(child, exited, { graceMs: 100, log })).toBe(0);
  expect(stages).toEqual([]);
});

// A child that records what it was told, in order, and leaves at the first signal: the order is
// the point, so no process is needed.
const recording = () => {
  const calls: string[] = [];
  const { promise: exited, resolve: leave } = Promise.withResolvers<number | null>();
  const fakeChild = {
    pid: undefined,
    stdin: { end: () => void calls.push('stdin end') },
    kill: (name: string) => {
      calls.push(name);
      leave(null);
      return true;
    },
  };
  return { child: fakeChild as unknown as ChildProcess, exited, calls };
};

test('an interrupt (eof false) starts at SIGTERM and never closes stdin first', async () => {
  const { child, exited, calls } = recording();
  const stages: [string, boolean][] = [];
  const log = (stage: string, interrupt: boolean): void => void stages.push([stage, interrupt]);
  await closeChild(child, exited, { graceMs: 10, eof: false, log });
  expect(calls).toEqual(['SIGTERM']);
  expect(stages).toEqual([['SIGTERM', true]]);
});

test('a close (eof true) closes stdin before SIGTERM', async () => {
  const { child, exited, calls } = recording();
  await closeChild(child, exited, { graceMs: 10, eof: true });
  expect(calls).toEqual(['stdin end', 'SIGTERM']);
});
