import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { tempFolder } from '../temp-folder.ts';

const program = fileURLToPath(new URL('replay.ts', import.meta.url));
const toolAnswer = (id: number): object => ({ response: { response: { mcp_response: { id } } } });
const usage = { request: { subtype: 'get_usage' } };
const rows = [
  { dir: 'in', line: toolAnswer(1) },
  { dir: 'out', line: toolAnswer(1) },
  { dir: 'in', line: usage },
  { dir: 'out', line: { said: 'usage' } },
];

const replayed = async (...sent: object[]): Promise<{ code: unknown; said: string }> => {
  const folder = await tempFolder();
  const recording = join(folder, 'made.jsonl');
  await writeFile(recording, rows.map((row) => JSON.stringify(row)).join('\n'));
  await writeFile(join(folder, 'made.history.jsonl'), '');
  const child = spawn(process.execPath, [program, '--session-id=one'], {
    env: { REPLAY_FILE: recording, CLAUDE_CONFIG_DIR: folder },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const ended = once(child, 'close');
  child.stdin.end(sent.map((line) => `${JSON.stringify(line)}\n`).join(''));
  const said = await text(child.stdout);
  const [code] = await ended;
  return { code, said };
};

const all = `${JSON.stringify(toolAnswer(1))}\n${JSON.stringify({ said: 'usage' })}\n`;

test.each([
  ['as it was recorded', [toolAnswer(1), usage], { code: 0, said: all }],
  ['with the answer for a tool of Flux later', [usage, toolAnswer(1)], { code: 0, said: all }],
  ['with something else than was recorded', [{ other: 1 }], { code: 9, said: '' }],
])('a recording is played back %s', async (_, sent, expected) => {
  expect(await replayed(...sent)).toEqual(expected);
});
