import { expect, test } from 'vitest';

import type { Pending } from './map-claude-line.ts';
import { mapClaudeLine } from './map-claude-line.ts';
import type { ClaudeLine } from './parse-stream-line.ts';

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
