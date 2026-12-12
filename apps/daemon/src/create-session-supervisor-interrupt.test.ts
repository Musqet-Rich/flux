import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { stubAgentRig } from '../test/stub-agent-rig.ts';
import { claudeAdapter } from './claude/claude-adapter.ts';
import type { AgentProcess } from './claude/spawn-claude.ts';

// The operator's interrupt between a write and the harness opening its turn (architecture.md §
// Harness traps). Stopped there, a harness that has not read the write yet loses it, while one
// stopped a moment later keeps it in its history: which one the operator got was a race. The
// stub harness reads its writes only when the test says, opening the turn with a captured `init`.

const fixture = fileURLToPath(
  new URL('../test/fixtures/claude/session-two-turns.jsonl', import.meta.url),
);
const init =
  readFileSync(fixture, 'utf8')
    .split('\n')
    .find((line) => line.includes('"subtype":"init"')) ?? '';

interface Stub {
  agent: AgentProcess;
  // Every write the harness read, so its history holds it.
  taken: string[];
  stops: number;
  // The harness reads what it was sent and opens the turn, unless it was already stopped.
  begin: () => void;
}

const stub = (): Stub => {
  const lines: ((line: string) => void)[] = [];
  const exits: ((code: number | null) => void)[] = [];
  const sent: string[] = [];
  const s: Stub = {
    taken: [],
    stops: 0,
    begin: () => {
      if (s.stops > 0) return;
      s.taken.push(...sent.splice(0));
      for (const listener of lines) listener(init);
    },
    agent: {
      send: (text) => void sent.push(text),
      interrupt: () => {
        s.stops += 1;
        queueMicrotask(() => {
          for (const listener of exits) listener(null);
        });
      },
      onLine: (listener) => void lines.push(listener),
      onExit: (listener) => void exits.push(listener),
      close: () => Promise.resolve(null),
      kill: () => {},
      stderr: () => '',
    },
  };
  return s;
};

const until = (check: () => boolean): Promise<void> =>
  new Promise((resolve) => {
    const poll = (): void => {
      if (check()) resolve();
      else setImmediate(poll);
    };
    poll();
  });

const rigWith = async (s: Stub, graceMs?: number) =>
  stubAgentRig(
    'claude',
    (cwd) => claudeAdapter(cwd, { configDir: `${cwd}-claude` }),
    () => s.agent,
    graceMs,
  );

test('an interrupt before the turn opens waits for it, so the write is in the history', async () => {
  const s = stub();
  const rig = await rigWith(s);
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  rig.supervisor.interrupt();
  expect(s.stops).toBe(0);
  s.begin();
  await until(() => rig.supervisor.state() === 'ended');
  expect(s.taken).toHaveLength(1);
  expect(s.stops).toBe(1);
});

test('a turn that never opens is stopped once the grace runs out', async () => {
  const s = stub();
  const rig = await rigWith(s, 20);
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  rig.supervisor.interrupt();
  await until(() => rig.supervisor.state() === 'ended');
  expect([s.stops, s.taken.length]).toEqual([1, 0]);
});

test('a second interrupt stops at once', async () => {
  const s = stub();
  const rig = await rigWith(s);
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  rig.supervisor.interrupt();
  rig.supervisor.interrupt();
  expect(s.stops).toBe(1);
  await until(() => rig.supervisor.state() === 'ended');
});

test('an interrupt once the turn has opened stops at once', async () => {
  const s = stub();
  const rig = await rigWith(s);
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  s.begin();
  await until(() => rig.agentSessionId() !== null);
  rig.supervisor.interrupt();
  expect(s.stops).toBe(1);
  await until(() => rig.supervisor.state() === 'ended');
});
