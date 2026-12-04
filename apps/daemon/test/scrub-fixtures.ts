#!/usr/bin/env node
// Scrubs captured recordings in place (scrub-recording.ts says what goes). Part of capturing a
// fixture, not hand-editing one (engineering.md § Testing): run it on a capture before committing.
//   node apps/daemon/test/scrub-fixtures.ts [file ...]
// With no files it scrubs every recording under apps/daemon/test/fixtures. Extra words to remove
// (an organisation name, say) come from FLUX_SCRUB_WORDS (comma-separated) and from
// `.flux-scrub-words` at the repository root (one per line, gitignored); by default there are
// none. It refuses to write a file whose JSON no longer parses after the scrub.
// Node 24 runs this .ts directly (type stripping), so it needs no build step.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { fileURLToPath } from 'node:url';

import { recordingFiles } from './recording-files.ts';
import { scrubRecording } from './scrub-recording.ts';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const wordsFile = `${root}.flux-scrub-words`;
const words = [
  ...(process.env['FLUX_SCRUB_WORDS'] ?? '').split(','),
  ...(existsSync(wordsFile) ? readFileSync(wordsFile, 'utf8').split('\n') : []),
]
  .map((w) => w.trim())
  .filter((w) => w !== '' && !w.startsWith('#'));

const options = { home: homedir(), user: userInfo().username, words };

// JSON.parse throws on a broken line, which stops the run before anything broken is written.
const assertJson = (path: string, text: string): void => {
  if (path.endsWith('.jsonl')) {
    for (const line of text.split('\n').filter((l) => l.trim() !== '')) JSON.parse(line);
  } else if (path.endsWith('.json')) {
    JSON.parse(text);
  }
};

const given = process.argv.slice(2);
const files =
  given.length > 0
    ? given
    : recordingFiles(fileURLToPath(new URL('fixtures/', import.meta.url)), true);
let changed = 0;
for (const path of files) {
  const before = readFileSync(path, 'utf8');
  const after = scrubRecording(before, options);
  assertJson(path, after);
  if (after !== before) {
    writeFileSync(path, after);
    changed += 1;
    process.stdout.write(`scrubbed ${path}\n`);
  }
}
process.stdout.write(`${changed} of ${files.length} files changed (${words.length} extra words)\n`);
