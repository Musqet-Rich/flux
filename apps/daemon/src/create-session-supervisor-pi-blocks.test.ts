import { fluxEvent } from '@flux/protocol';
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

import { stubAgentRig } from '../test/stub-agent-rig.ts';
import type { AgentProcess } from './claude/spawn-claude.ts';
import { piAdapter } from './pi/pi-adapter.ts';

// pi streams a message's text blocks one after another and says them all whole at `message_end`,
// so what was streamed is settled block by block: each is logged once, as pi ended it.

const captured = readFileSync(
  new URL('../test/fixtures/pi/text-reply.jsonl', import.meta.url),
  'utf8',
).split('\n');
const lineWith = (...needles: string[]): string =>
  captured.find((line) => needles.every((needle) => line.includes(needle))) ?? '';

// The captured lines with only their text swapped, and the message's one block repeated for each.
const delta = (text: string): string =>
  lineWith('"text_delta"').replace('"delta":"pong"', `"delta":${JSON.stringify(text)}`);
const messageEnd = (blocks: string[]): string =>
  lineWith('"type":"message_end"', '"role":"assistant"').replace(
    '{"type":"text","text":"pong"}',
    blocks.map((text) => JSON.stringify({ type: 'text', text })).join(','),
  );
const settled = lineWith('"type":"agent_settled"');

const started = async () => {
  const lines: ((line: string) => void)[] = [];
  const exits: ((code: number | null) => void)[] = [];
  const agent: AgentProcess = {
    send: () => {},
    interrupt: () => {},
    onLine: (listener) => void lines.push(listener),
    onExit: (listener) => void exits.push(listener),
    close: () => Promise.resolve(null),
    kill: () => {},
    stderr: () => '',
  };
  const rig = await stubAgentRig('pi', piAdapter, () => agent);
  await rig.supervisor.send('go', [], [], null, [], 'operator');
  const say = (line: string): void => {
    for (const listener of lines) listener(line);
  };
  const exit = (): void => {
    for (const listener of exits) listener(null);
  };
  const state = (wanted: string): Promise<void> =>
    expect.poll(() => rig.supervisor.state()).toBe(wanted);
  const replies = (): string[] =>
    rig.emitted.flatMap((e) =>
      fluxEvent.isKnown(e) && e.type === 'msg.assistant' ? [e.payload.text] : [],
    );
  return { say, exit, state, replies };
};

test.each([
  ['two blocks', ['First.', 'Second.']],
  ['a blank block first', ['\n\n', 'Answer.']],
  ['a blank block between', ['Answer.', '\n\n', 'More.']],
])('a message of %s logs each once', async (_name, blocks) => {
  const pi = await started();
  for (const text of blocks) pi.say(delta(text));
  pi.say(messageEnd(blocks));
  pi.say(settled);
  await pi.state('idle');
  expect(pi.replies()).toEqual(blocks);
});

test('blocks read whole after the exit add only what it had not kept', async () => {
  const pi = await started();
  for (const text of ['First.', 'Sec']) pi.say(delta(text));
  pi.exit();
  await pi.state('ended');
  pi.say(messageEnd(['First.', 'Second.', 'Third.']));
  await expect.poll(pi.replies).toEqual(['First.Sec', 'ond.', 'Third.']);
});
