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

// A write that carried images replays as a content array: its text is the echo, and the image's
// data is never kept, so a replay is never logged raw with it.
test.each([
  [
    [
      { type: 'text', text: 'look' },
      { type: 'image', source: { data: 'AAAA' } },
    ],
    'look',
  ],
  [[{ type: 'image', source: { data: 'AAAA' } }], ''],
  [
    [
      { type: 'text', text: 'a' },
      { type: 'text', text: 'b' },
    ],
    'a\nb',
  ],
])('a replayed content array %j echoes %j', (content, text) => {
  const line = { type: 'user', message: { role: 'user', content }, isReplay: true };
  expect(parseStreamLine(JSON.stringify(line))).toEqual({ kind: 'echo', text });
});
