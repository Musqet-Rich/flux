import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { recordingFiles } from './recording-files.ts';
import { recordingLeaks } from './recording-leaks.ts';

// The guard: no committed recording carries a home directory, a claude.ai connector name, an
// email address, a credential shape or a banned word (engineering.md § Testing). A failure
// names the file, the kind and the line; re-run the scrubber (scrub-fixtures.ts) on the file.

// Hashed banned words: the sha256 of each word's lowercase spelling, so this public repository
// does not spell the words it bans. A recording is split into runs of letters and digits, and
// any run, or pair of runs joined by one hyphen, whose hash is listed here fails the guard. Add a
// word or pair with
//   printf '%s' word | shasum -a 256
const bannedWordHashes = new Set([
  'ccac4f0ddd0eb3d5a7dbdea746ca8902631033beac278a97707876d72b95c440', // secrets-allow: a sha256 of a banned word
  '1091c4cde9008747e48d699ff6c9b9740447c01c80955019784036d72d904da3', // secrets-allow: a sha256 of a banned word
  'b80d71ffb64a8fc8bbac4cfff89a7b6fa144f8d0ae03aea5ca329bb925672a15', // secrets-allow: a sha256 of a banned word
  'f29ec32ce8a81b4a45fceed1702a0af4d55d6d847fcc15ae3c2efed9482b355a', // secrets-allow: a sha256 of a banned word
  // Hyphenated pairs: the repository owner, and what is left of it if only its first word goes.
  '166e89837a5f74897c264df2a71b8a564ba2d62c4b904d83b2c9dc141f9bb86f', // secrets-allow: a sha256 of a banned pair
  '3e3fb50f5e5c2c6629a31f0fcdf66673e66884a2392706d8ffba8c0a949eeea9', // secrets-allow: a sha256 of a banned pair
]);

const fixtures = fileURLToPath(new URL('fixtures/', import.meta.url));

test.each(recordingFiles(fixtures, false))('%s leaks nothing', (path) => {
  expect(recordingLeaks(readFileSync(path, 'utf8'), bannedWordHashes)).toEqual([]);
});

// The guard must be able to fail: each shape it refuses, built at run time so this file does not
// itself hold a credential-shaped string.
const sha256 = (word: string): string => createHash('sha256').update(word).digest('hex');
const filler = 'a1B2c3D4'.repeat(4);

test.each([
  ['home path', '{"cwd":"/Users/someone/code"}'],
  ['home path', '{"cwd":"/home/someone/code"}'],
  ['home path', '{"dir":"/tmp/-Users-someone-code-flux/x"}'],
  ['claude.ai connector', '{"mcp_servers":[{"name":"claude.ai Calendar","status":"connected"}]}'],
  ['claude.ai connector tool', '{"tools":["mcp__claude_ai_Calendar__list_events"]}'],
  ['claude.ai connector tool', '{"tools":["mcp__claude_ai_Connector1__list_events"]}'],
  ['email address', '{"text":"mail someone@example.org"}'],
  ['token', `{"text":"sk-ant-${filler}"}`],
  ['token', `{"text":"ghp_${filler}"}`],
  ['token', `{"text":"Bearer ${filler}"}`],
  ['token', `{"access_token":"${filler}"}`], // secrets-allow: a filler built at run time
  ['token', `{"text":"eyJ${filler}.eyJ${filler}.${filler}"}`],
])('the guard refuses a %s', (kind, text) => {
  expect(recordingLeaks(text, new Set())).toEqual([{ kind, line: 1 }]);
});

test('the guard refuses a banned word by its hash, in any case, and reports the line', () => {
  const text = '{"a":1}\n{"text":"see Zanzibar_Brain and zanzibar-marketplace"}\n';
  expect(recordingLeaks(text, new Set([sha256('zanzibar')]))).toEqual([
    { kind: 'banned word', line: 2 },
    { kind: 'banned word', line: 2 },
  ]);
});

test('the guard refuses a banned hyphenated pair without banning either word alone', () => {
  const text = '{"repo":"zanzibar-person/flux"}\n{"text":"a person and zanzibar, apart"}\n';
  expect(recordingLeaks(text, new Set([sha256('zanzibar-person')]))).toEqual([
    { kind: 'banned word', line: 1 },
  ]);
});

test('the guard accepts the placeholders and ordinary ids', () => {
  const text = [
    '{"cwd":"/home/user/code","dir":"/tmp/-home-user-code-flux/x"}',
    '{"mcp_servers":[{"name":"claude.ai Connector1"}],"tools":["mcp__claude_ai_Connector1__tool1"]}',
    '{"email":"redacted@example.com","session_id":"73ccd0c9-0938-49eb-9548-e002f2d31a8d"}',
    '{"apiKeySource":"none","credential_expires_at":"2026-12-30T02:33:44.356Z","token":"[redacted]"}', // secrets-allow: not a credential
    '{"text":"the claude.ai connectors were off; a task-runner ran"}',
  ].join('\n');
  expect(recordingLeaks(text, new Set([sha256('zanzibar')]))).toEqual([]);
});
