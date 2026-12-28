import { expect, test } from 'vitest';

import { messageEvents } from './message-events.ts';

const text = { type: 'text', text: 'hello' };

test('text and tool calls, each with the call it belongs to', () => {
  const call = { type: 'tool_use', id: 't', name: 'Bash', input: { command: 'ls' } };
  const message = { content: [text, call, { type: 'thinking' }, { type: 'text', text: '' }] };
  const started = { kind: 'tool-started', id: 't', tool: 'Bash', input: { command: 'ls' } };
  expect(messageEvents({ type: 'assistant', message, parent_tool_use_id: null })).toEqual([
    { kind: 'text', text: 'hello' },
    started,
  ]);
  expect(messageEvents({ type: 'assistant', message, parent_tool_use_id: 'p' })).toEqual([
    { kind: 'text', text: 'hello', within: 'p' },
    { ...started, within: 'p' },
  ]);
});

test('the output of a tool, as text or in parts', () => {
  const content = [
    { type: 'tool_result', tool_use_id: 'a', content: 'one' },
    { type: 'tool_result', tool_use_id: 'b', content: [text, { type: 'image' }, text] },
    { type: 'tool_result', tool_use_id: 'c', content: 'no', is_error: true },
    text,
  ];
  expect(messageEvents({ type: 'user', message: { content } })).toEqual([
    { kind: 'tool-ended', id: 'a', output: 'one', failed: false },
    { kind: 'tool-ended', id: 'b', output: 'hello\nhello', failed: false },
    { kind: 'tool-ended', id: 'c', output: 'no', failed: true },
  ]);
  // What the person sent comes back as well.
  expect(messageEvents({ type: 'user', message: { content: 'hello' } })).toEqual([]);
});

test('live text is told for the main agent only', () => {
  const event = { type: 'content_block_delta', delta: { type: 'text_delta', text: 'he' } };
  const thinking = { ...event, delta: { type: 'thinking_delta', thinking: 'hm' } };
  const live = [{ kind: 'text-part', text: 'he' }];
  expect(messageEvents({ type: 'stream_event', event })).toEqual(live);
  expect(messageEvents({ type: 'stream_event', event: thinking })).toEqual([]);
  expect(messageEvents({ type: 'stream_event', event, parent_tool_use_id: 'p' })).toEqual([]);
});

test('text no model wrote is told only when it is the output of a command', () => {
  const message = { model: '<synthetic>', content: [text] };
  expect(messageEvents({ type: 'assistant', message })).toEqual([]);
  const typed = { type: 'assistant', message, local_command_source: 'x' };
  expect(messageEvents(typed)).toEqual([{ kind: 'text', text: 'hello' }]);
});
