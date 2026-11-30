import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

import type { Pending } from './map-claude-line.ts';
import { mapClaudeLine } from './map-claude-line.ts';
import type { ClaudeLine } from './parse-stream-line.ts';
import { parseStreamLine } from './parse-stream-line.ts';

// Compactions and the session's context (ADR 0042 § 20), beside map-claude-line.test.ts.

const cwd = '/w';

const fresh = (): Pending => ({ tools: new Map(), thinking: null, agents: new Map() });

const boundaryLine = (under?: string): ClaudeLine => ({
  kind: 'compact_boundary',
  trigger: 'auto',
  preTokens: 200_000,
  postTokens: 20_000,
  durationMs: 1,
  ...(under === undefined ? {} : { parent: under }),
});

// ADR 0042 § 20: the result slot is the main agent's. A subagent's failed status never marks
// the main agent's later boundary as failed, a subagent's boundary is never the session's
// compaction, and a main-agent `result` clears a status whose boundary never came.
test("a compaction's result is the main agent's own, and only its boundary is the session's", () => {
  const pending = fresh();
  mapClaudeLine({ kind: 'compact_status', result: 'failure', parent: 'task1' }, pending, cwd);
  const main = mapClaudeLine(boundaryLine(), pending, cwd);
  expect(main.events[0]?.payload).toMatchObject({ result: 'success' });
  expect(main.compacted).toEqual({ postTokens: 20_000 });
  // The subagent's own boundary still reads its own status, under its parent, and is no signal.
  const sub = mapClaudeLine(boundaryLine('task1'), pending, cwd);
  expect(sub.events[0]).toMatchObject({ parent: 'task1', payload: { result: 'failure' } });
  expect(sub.compacted).toBeUndefined();
  // A failed status left over at a turn's end does not fail the next turn's boundary.
  mapClaudeLine({ kind: 'compact_status', result: 'failure' }, pending, cwd);
  mapClaudeLine({ kind: 'result', isError: false }, pending, cwd);
  expect(mapClaudeLine(boundaryLine(), pending, cwd).compacted).toEqual({ postTokens: 20_000 });
});

const replay = (name: string) => {
  const pending = fresh();
  const source = new URL(`../../test/fixtures/claude/${name}.jsonl`, import.meta.url);
  return readFileSync(source, 'utf8')
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => mapClaudeLine(parseStreamLine(l) ?? { kind: 'other', data: l }, pending, cwd));
};

// ADR 0042 § 20, against a real `/compact`: its `compacting` status and its result's status line
// mark the turn as the compaction's own, it makes no model call, and its boundary is the session's.
test('a real /compact turn shows its compaction lines and no model call; a plain turn neither', () => {
  const mapped = replay('compact-manual');
  const ends = mapped.map((m, i) => ({ ended: m.turnEnded, i })).filter((e) => e.ended === true);
  const [first, compact] = ends.map((e) => e.i) as [number, number];
  const compactTurn = mapped.slice(first + 1, compact + 1);
  expect(compactTurn.filter((m) => m.compacting === true)).toHaveLength(2);
  expect(compactTurn.some((m) => m.context !== undefined)).toBe(false);
  const compactions = compactTurn.filter((m) => m.compacted !== undefined).map((m) => m.compacted);
  expect(compactions).toEqual([{ postTokens: 2871 }]);
  expect(mapped.slice(0, first).some((m) => m.compacting === true)).toBe(false);
  expect(mapped.some((m) => m.turnError === true)).toBe(false);
});

// A `/compact` with nothing to compact shows no compaction line at all: the nudge sequence knows
// its turn by the absence of a model call, and counts it failed for want of a boundary.
test('a no-op /compact turn has no compaction line and no model call', () => {
  const mapped = replay('compact-no-op');
  const end = mapped.findIndex((m) => m.turnEnded === true);
  const turn = mapped.slice(0, end + 1);
  expect(turn.some((m) => m.compacting === true)).toBe(false);
  expect(turn.some((m) => m.compacted !== undefined)).toBe(false);
  expect(turn.some((m) => m.context !== undefined)).toBe(false);
});

test('a result that is an error ends the turn as errored', () => {
  const mapped = mapClaudeLine({ kind: 'result', isError: true }, fresh(), cwd);
  expect(mapped).toMatchObject({ turnEnded: true, turnError: true });
});

// ADR 0042 § 20: which turn is whose. Each turn opens with `init`, and a hook starting shows a
// turn on its way; the hook line is still logged as the raw row it always was.
test('init opens a turn and a hook starting shows one coming, from a real capture', () => {
  const mapped = replay('session-two-turns');
  expect(mapped.filter((m) => m.turnStart === true)).toHaveLength(2);
  const hooks = mapped.filter((m) => m.hookStarted === true);
  expect(hooks).toHaveLength(2);
  expect(hooks.map((m) => m.events[0]?.type)).toEqual(['raw', 'raw']);
});
