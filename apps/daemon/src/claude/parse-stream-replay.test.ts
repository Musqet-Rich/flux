import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

import { parseStreamLine } from './parse-stream-line.ts';

// Replayed lines in real captures: a write's echo is `echo`, what Claude replays of its own (a
// slash command's output, a background task's notification) stays `other`, logged raw as before.
test.each([
  ['queued-mid-turn', ['echo', 'echo']],
  ['compact-manual', ['other']],
  ['stop-hook-tasks', ['echo', 'other', 'echo']],
])('the replayed lines of %s parse as %j', (fixture, kinds) => {
  const replays = readFileSync(
    new URL(`../../test/fixtures/claude/${fixture}.jsonl`, import.meta.url),
    'utf8',
  )
    .split('\n')
    .filter((l) => l.includes('"isReplay":true'))
    .map((l) => parseStreamLine(l)?.kind);
  expect(replays).toEqual(kinds);
});
