#!/usr/bin/env node
// Plays a recording back in place of the real program. It says a line only once it was sent all
// that came before that line, and ends at once when it is sent something else than was recorded.
// Only what is said about the tools of Flux may come a little sooner or later than it did, as nothing
// else waits for it.
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { isDeepStrictEqual } from 'node:util';

import { record } from '../../src/agent/claude/record.ts';
import { readRows, type Row } from './read-rows.ts';
import { recordingFiles } from './recording-files.ts';

// Asked who is signed in: nobody, in a home that is made up.
if (process.argv.includes('auth')) {
  console.log(JSON.stringify({ loggedIn: false }));
  process.exit(1);
}

const session = process.argv.map((arg) => /^--(session-id|resume)=(.*)$/u.exec(arg)).find(Boolean);
const files = recordingFiles(process.env['REPLAY_FILE'] ?? '', session?.[1] === 'resume');
const rows = readRows(files.said);

// What the real one had written down by the time it was gone.
const folder = join(process.env['CLAUDE_CONFIG_DIR'] ?? '', 'projects', 'work');
mkdirSync(folder, { recursive: true });
copyFileSync(files.history, join(folder, `${session?.[2] ?? ''}.jsonl`));

// Ids that fluxd makes up anew each time, from the recorded one to the one of now.
const ids = new Map<string, string>();
const ofNow = (line: Row['line']): Row['line'] => {
  let text = JSON.stringify(line);
  for (const [then, now] of ids) text = text.replaceAll(then, now);
  return JSON.parse(text) as Row['line'];
};

const goOn = (): void => {
  while (rows[0]?.dir === 'out') {
    process.stdout.write(`${JSON.stringify(ofNow(rows[0].line))}\n`);
    rows.shift();
  }
};

const isToolAnswer = ({ response }: Row['line']): boolean =>
  'mcp_response' in record(record(response)['response']);

// It asks for the tools of Flux on its own, beside all else.
const isAboutTools = (line: Row['line']): boolean =>
  isToolAnswer(line) || record(line['request'])['subtype'] === 'mcp_message';

// The next that it was sent of this sort, before it said any more. What it says about the tools of
// Flux waits for no more than an answer about them, so that does not count.
const nextLike = (line: Row['line']): Row['line'] => {
  const end = rows.findIndex((row) => row.dir === 'out' && !isAboutTools(row.line));
  const block = end === -1 ? rows : rows.slice(0, end);
  const at = block.findIndex(
    (row) => row.dir === 'in' && isToolAnswer(row.line) === isToolAnswer(line),
  );
  return at === -1 ? {} : (rows.splice(at, 1)[0]?.line ?? {});
};

createInterface({ input: process.stdin }).on('line', (text) => {
  const line = record(JSON.parse(text));
  const expected = nextLike(line);
  for (const name of ['request_id', 'uuid']) {
    const [then, now] = [expected[name], line[name]];
    if (typeof then === 'string' && typeof now === 'string') ids.set(then, now);
  }
  if (!isDeepStrictEqual(line, ofNow(expected))) process.exit(9);
  goOn();
});
