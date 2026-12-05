import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

import type { Pending } from './map-claude-line.ts';
import { mapClaudeLine } from './map-claude-line.ts';
import { parseStreamLine } from './parse-stream-line.ts';

// The facts ADR 0042 step 2 builds on (design note §§ 4, 19), checked against real captures
// (fixtures/claude/capture-routing.mjs). If Claude changes any of them, these fail first.

const fixture = (name: string, ext = 'jsonl'): Record<string, unknown>[] =>
  readFileSync(new URL(`../../test/fixtures/claude/${name}.${ext}`, import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l !== '')
    .map((l) => JSON.parse(l) as Record<string, unknown>);

interface Line {
  raw: Record<string, unknown>;
  types: string[];
}

const mapped = (pending: Pending, raw: Record<string, unknown>): Line => {
  const line = parseStreamLine(JSON.stringify(raw));
  const types = line === null ? [] : mapClaudeLine(line, pending, '/w').events.map((e) => e.type);
  return { raw, types };
};

// Each raw line with the event types the daemon maps it to.
const replay = (name: string): Line[] => {
  const pending: Pending = { tools: new Map(), thinking: null, agents: new Map() };
  return fixture(name).map((raw) => mapped(pending, raw));
};

const has = (type: string) => (l: Line) => l.types.includes(type);
const positions = (lines: Line[], match: (l: Line) => boolean): number[] =>
  lines.flatMap((l, i) => (match(l) ? [i] : []));

const isEcho = (text: string) => (l: Line) =>
  l.raw['type'] === 'user' &&
  l.raw['isReplay'] === true &&
  (l.raw['message'] as { content?: unknown } | undefined)?.content === text;
const isFeedback = (l: Line) => l.raw['type'] === 'user' && l.raw['isSynthetic'] === true;

// For each turn (lines up to each `result`): where its replies and the hook's feedback sit.
const stopTurns = (lines: Line[]) => {
  const ends = positions(lines, has('turn.ended'));
  return ends.map((end, i) => {
    const turn = lines.slice(i === 0 ? 0 : ends[i - 1], end);
    return {
      replies: positions(turn, has('msg.assistant')),
      feedback: positions(turn, isFeedback),
    };
  });
};

test('a write sent while a turn runs folds into that turn: one result, its echo before it', () => {
  const lines = replay('queued-mid-turn');
  const [toolEnd] = positions(lines, has('tool.end'));
  const [echo] = positions(lines, isEcho('Reply with the single word second.'));
  const ends = positions(lines, has('turn.ended'));
  expect(ends).toHaveLength(1);
  expect(echo).toBeGreaterThan(Number(toolEnd));
  expect(ends[0]).toBeGreaterThan(Number(echo));
});

test('a backgrounded command is an open task, and its end starts a turn with no write', () => {
  const lines = replay('background-task');
  expect(lines.find(has('task.started'))?.raw).toMatchObject({ is_backgrounded: true });
  const ends = positions(lines, has('turn.ended'));
  const [taskEnd] = positions(lines, has('task.ended'));
  expect(ends).toHaveLength(2);
  // The task outlives the first turn, and the second turn opens after it with no user line.
  expect(taskEnd).toBeGreaterThan(Number(ends[0]));
  const between = lines.slice(taskEnd, ends[1]);
  expect(between.map((l) => l.raw['type'])).not.toContain('user');
  expect(between.map((l) => l.raw['subtype'])).toContain('init');
});

test('a blocking Stop hook continues the turn: one result per turn, nothing logged as failed', () => {
  const lines = replay('stop-hook');
  // Each turn's reply is on stdout before the hook's feedback, and the continued reply after it.
  expect(stopTurns(lines)).toEqual([
    { replies: [expect.any(Number), expect.any(Number)], feedback: [expect.any(Number)] },
    { replies: [expect.any(Number), expect.any(Number)], feedback: [expect.any(Number)] },
  ]);
  for (const turn of stopTurns(lines)) {
    expect(turn.feedback[0]).toBeGreaterThan(Number(turn.replies[0]));
    expect(turn.feedback[0]).toBeLessThan(Number(turn.replies[1]));
  }
  const types = lines.flatMap((l) => l.types);
  expect(types).not.toContain('hook.failed');
  expect(types).not.toContain('msg.user');
  // The hook sees the turn's last reply, and `stop_hook_active` on the continued stop.
  const inputs = fixture('stop-hook', 'hook-input.jsonl');
  expect(inputs.map((i) => [i['stop_hook_active'], i['last_assistant_message']])).toEqual([
    [false, 'ok'],
    [true, 'reported'],
    [false, 'again'],
    [true, 'reported'],
  ]);
});

test("a Stop hook's background_tasks lists only tasks still running, never one that ended", () => {
  const lines = replay('stop-hook-tasks');
  // The short backgrounded task (and the foreground Bash call, a task too) ends before the first
  // turn's end; the long one after it, and its end starts the second turn by itself.
  const ends = positions(lines, has('turn.ended'));
  const taskEnds = positions(lines, has('task.ended'));
  expect(ends).toHaveLength(3);
  expect(taskEnds.map((at) => at < Number(ends[0]))).toEqual([true, true, false]);
  expect(taskEnds[2]).toBeLessThan(Number(ends[1]));
  const inputs = fixture('stop-hook-tasks', 'hook-input.jsonl');
  const tasks = inputs.map((i) => i['background_tasks'] as Record<string, unknown>[]);
  expect(tasks.map((list) => list.map((task) => [task['status'], task['command']]))).toEqual([
    [['running', 'sleep 25; echo slow-done']],
    [],
    [],
  ]);
});
