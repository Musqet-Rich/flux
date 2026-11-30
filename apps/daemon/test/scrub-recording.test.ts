import { expect, test } from 'vitest';

import { recordingLeaks } from './recording-leaks.ts';
import { scrubRecording } from './scrub-recording.ts';

// Built at run time so this file does not itself hold a credential-shaped string.
const filler = 'a1B2c3D4'.repeat(4);
const options = { home: '/Users/someone', user: 'someone', words: ['Zanzibar'] };
const scrub = (text: string): string => scrubRecording(text, options);

test('the home directory, any other home and the folder spelling become /home/user', () => {
  expect(
    scrub(
      '{"cwd":"/Users/someone/code","p":"/home/other/x","d":"/tmp/-Users-someone-code-flux/y"}',
    ),
  ).toBe('{"cwd":"/home/user/code","p":"/home/user/x","d":"/tmp/-home-user-code-flux/y"}');
});

test('the login name as a word becomes user, but not inside another word', () => {
  expect(scrub('-rw-r--r--  1 someone  staff  4 a.txt; someones')).toBe(
    '-rw-r--r--  1 user  staff  4 a.txt; someones',
  );
});

test('connectors and their tools are numbered in order of first appearance', () => {
  const text = [
    '{"mcp_servers":[{"name":"claude.ai Google Drive"},{"name":"claude.ai Mail"}]}',
    '{"tools":["mcp__claude_ai_Mail__send","mcp__claude_ai_Google_Drive__search","mcp__claude_ai_Mail__read","mcp__claude_ai_Mail__send"]}',
    '{"text":"needs auth: claude.ai Mail"}',
  ].join('\n');
  expect(scrub(text)).toBe(
    [
      '{"mcp_servers":[{"name":"claude.ai Connector1"},{"name":"claude.ai Connector2"}]}',
      '{"tools":["mcp__claude_ai_Connector2__tool1","mcp__claude_ai_Connector1__tool1","mcp__claude_ai_Connector2__tool2","mcp__claude_ai_Connector2__tool1"]}',
      '{"text":"needs auth: claude.ai Connector2"}',
    ].join('\n'),
  );
});

test('a longer connector name is not cut by a shorter one it starts with', () => {
  expect(scrub('"claude.ai Chat" "claude.ai Chat Pro"')).toBe(
    '"claude.ai Connector1" "claude.ai Connector2"',
  );
});

test('new connectors are numbered after placeholders already present', () => {
  expect(scrub('"claude.ai Connector3" "claude.ai Mail"')).toBe(
    '"claude.ai Connector3" "claude.ai Connector4"',
  );
});

test('extra words go in any case, keeping the case, but not inside another word', () => {
  expect(scrub('Zanzibar_Brain zanzibar-market ZANZIBAR zanzibars')).toBe(
    'Acme_Brain acme-market ACME zanzibars',
  );
});

test('a phrase goes whole before a shorter word inside it', () => {
  const words = ['Zanzibar', 'zanzibar-person'];
  expect(
    scrubRecording('github.com/Zanzibar-Person/flux and Zanzibar', { home: '', user: '', words }),
  ).toBe('github.com/Acme/flux and Acme');
});

test('emails and credential shapes are redacted, dates and ids are not', () => {
  const text = `{"a":"x@y.example.org","b":"sk-${filler}","access_token":"${filler}","when":"2026-12-30T02:33:44.356Z","session_id":"73ccd0c9-0938-49eb-9548-e002f2d31a8d"}`; // secrets-allow: a filler built at run time
  expect(scrub(text)).toBe(
    '{"a":"redacted@example.com","b":"[redacted]","access_token":"[redacted]","when":"2026-12-30T02:33:44.356Z","session_id":"73ccd0c9-0938-49eb-9548-e002f2d31a8d"}', // secrets-allow: the redaction placeholder
  );
});

test('an auth field inside escaped JSON is redacted and the JSON still parses', () => {
  const text = JSON.stringify({ input: JSON.stringify({ token: filler }) });
  const out = scrub(text);
  expect(JSON.parse(out)).toEqual({ input: '{"token":"[redacted]"}' }); // secrets-allow: the redaction placeholder
});

test('the scrub is deterministic and idempotent, and its output passes the guard', () => {
  const text = `{"cwd":"/Users/someone/x","t":["mcp__claude_ai_Mail__send"],"e":"x@y.co","k":"sk-${filler}"}`;
  const once = scrub(text);
  expect(scrub(text)).toBe(once);
  expect(scrub(once)).toBe(once);
  expect(recordingLeaks(once, new Set())).toEqual([]);
});

test('with no home, user or words only the shapes are scrubbed', () => {
  expect(scrubRecording('/ someone Zanzibar', { home: '/', user: '', words: [' '] })).toBe(
    '/ someone Zanzibar',
  );
});
