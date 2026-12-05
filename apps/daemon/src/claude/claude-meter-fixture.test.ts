import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

import { sessionMeter } from '../session-meter.ts';
import type { Pending } from './map-claude-line.ts';
import { mapClaudeLine } from './map-claude-line.ts';
import { parseStreamLine } from './parse-stream-line.ts';

// Why the session meter rides on the write (docs/protocol.md § 7 Session meter), checked against a
// real capture (fixtures/claude/capture-meter.mjs): the model answers from the line alone, and the
// process run as the daemon runs it never echoes the write, so nothing maps it to a `msg.user`.

const read = (ext: string): string =>
  readFileSync(new URL(`../../test/fixtures/claude/meter-line.${ext}`, import.meta.url), 'utf8');

const lines = read('jsonl')
  .split('\n')
  .filter((l) => l !== '')
  .map((l) => JSON.parse(l) as Record<string, unknown>);

// Each raw line with the event types the daemon maps it to; a line that is not JSON maps to none.
const mappedTypes = (raws: Record<string, unknown>[]): string[] => {
  const pending: Pending = { tools: new Map(), thinking: null, agents: new Map() };
  return raws.flatMap((raw) => {
    const line = parseStreamLine(JSON.stringify(raw));
    return line === null ? [] : mapClaudeLine(line, pending, '/w').events.map((e) => e.type);
  });
};

const meta = JSON.parse(read('meta.json')) as {
  input: { message: { content: string } }[];
};

test('the write sent ends with the line the formatter makes today', () => {
  const line = sessionMeter.line({
    context: { tokens: 142_400, high: 150_000 },
    span: { ms: 47 * 60_000, tokens: 3_140_000, from: 'compaction' },
  });
  expect(line).toBe('meter: ctx 142k / 150k, 47 min and 3.1M tokens since last compaction');
  expect(meta.input[0]?.message.content).toMatch(
    /\n\nmeter: ctx 142k \/ 150k, 47 min and 3\.1M tokens since last compaction$/u,
  );
});

test('the model reads the line: the time it gives is only in the line', () => {
  const result = lines.find((l) => l['type'] === 'result');
  expect(result?.['result']).toBe('47');
});

test('the write is never echoed, so nothing maps it to a message of the operator', () => {
  const types = mappedTypes(lines);
  expect(lines.filter((l) => l['type'] === 'user')).toEqual([]);
  expect(types).not.toContain('msg.user');
  expect(JSON.stringify(lines)).not.toContain('since last compaction');
});
