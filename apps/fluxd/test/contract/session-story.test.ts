// @full-writes
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { tempFolder } from '../temp-folder.ts';
import { sessionStory } from './session-story.ts';

const program = fileURLToPath(new URL('replay.ts', import.meta.url));
const recording = fileURLToPath(new URL('../fixtures/claude/session.jsonl', import.meta.url));

test('a session with what the real Claude Code said, from its first message to its last', async () => {
  const told = await sessionStory.run({
    program,
    folder: await tempFolder(),
    server: 'http://127.0.0.1:9',
    recording,
    env: { REPLAY_FILE: recording },
  });
  expect(told).toEqual(sessionStory.expected);
  // It starts two processes, which takes seconds on a busy machine.
}, 30_000);
