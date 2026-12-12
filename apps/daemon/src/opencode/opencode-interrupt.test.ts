import type { ChildProcess } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { stubAgentRig } from '../../test/stub-agent-rig.ts';
import type { SpawnRequest } from '../create-session-supervisor.ts';
import { opencodeAdapter } from './opencode-adapter.ts';
import { spawnOpencode } from './spawn-opencode.ts';

// An interrupted opencode run, through the real supervisor (architecture.md § Harness traps).
// Each run is a fake child (opencode `run` hangs headless, ADR 0027) that writes the captured
// text turn's first line and is then cut short; a signal ends it at once.

const [stepStart = ''] = readFileSync(
  fileURLToPath(new URL('../../test/fixtures/opencode/opencode-text.jsonl', import.meta.url)),
  'utf8',
).split('\n');

interface FakeRun {
  child: ChildProcess;
  out: PassThrough;
}

const fakeRun = (): FakeRun => {
  const out = new PassThrough();
  const exits: ((code: number | null) => void)[] = [];
  const child = {
    pid: undefined,
    stdout: out,
    stderr: new PassThrough(),
    on: (event: string, listener: (code: number | null) => void) => {
      if (event === 'exit') exits.push(listener);
      return child;
    },
    once: (event: string, listener: (code: number | null) => void) => child.on(event, listener),
    kill: (): boolean => {
      queueMicrotask(() => {
        for (const listener of exits) listener(null);
      });
      return true;
    },
  };
  return { child: child as unknown as ChildProcess, out };
};

// The pool's opencode write side, every run kept.
const opencodeWith = (runs: FakeRun[]) => (request: SpawnRequest) =>
  spawnOpencode({
    cwd: request.cwd,
    ...(request.resume === undefined ? {} : { resume: request.resume }),
    spawn: () => {
      const run = fakeRun();
      runs.push(run);
      return run.child;
    },
    close: { graceMs: 5 },
  });

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

test('an interrupted run leaves the session out of running, and the next send resumes it', async () => {
  const runs: FakeRun[] = [];
  const rig = await stubAgentRig('opencode', opencodeAdapter, opencodeWith(runs));
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  runs[0]?.out.write(`${stepStart}\n`);
  await until(() => rig.emitted.some((e) => e.type === 'turn.started'));
  rig.supervisor.interrupt();
  await until(() => rig.supervisor.state() !== 'running');
  expect(rig.supervisor.state()).toBe('ended');
  await rig.supervisor.send('again', [], [], null, [], 'operator');
  expect(rig.spawns.at(-1)?.resume).toMatch(/^ses_/u);
});
