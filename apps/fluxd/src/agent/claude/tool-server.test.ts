import { expect, test } from 'vitest';

import { rounds } from '../../../test/rounds.ts';
import type { AgentTools } from '../agent.ts';
import { claudeQuestions } from './claude-questions.ts';
import { toolServer } from './tool-server.ts';

const input = { type: 'object', properties: {} };
const tools: AgentTools = {
  list: [{ name: 'flux_try', about: 'What it is for.', input }],
  call: (name, given) =>
    Promise.resolve({ text: `${name} ${JSON.stringify(given)}`, failed: name !== 'flux_try' }),
};
const asks = (message: unknown, server = 'flux'): Readonly<Record<string, unknown>> => ({
  type: 'control_request',
  request_id: 'r1',
  request: { subtype: 'mcp_message', server_name: server, message },
});

// What it writes when it is asked this.
const answered = async (message: object): Promise<object | undefined> => {
  const wrote: object[] = [];
  const server = toolServer((one) => {
    wrote.push(one);
  }, tools);
  expect(server.asked(asks({ jsonrpc: '2.0', id: 3, ...message }))).toBe(true);
  await rounds(2);
  expect(wrote).toHaveLength(1);
  return wrote[0];
};
const said = (response: object): object => ({
  type: 'control_response',
  response: {
    subtype: 'success',
    request_id: 'r1',
    response: { mcp_response: { jsonrpc: '2.0', id: 3, ...response } },
  },
});

test('it says hello in the version that is asked for', async () => {
  const hello = { capabilities: { tools: {} }, serverInfo: { name: 'flux', version: '1' } };
  const params = { protocolVersion: '2024-11-05' };
  expect(await answered({ method: 'initialize', params })).toEqual(
    said({ result: { protocolVersion: '2024-11-05', ...hello } }),
  );
  expect(await answered({ method: 'initialize' })).toEqual(
    said({ result: { protocolVersion: '2025-11-25', ...hello } }),
  );
});

test('it lists its tools so that the model sees them at once', async () => {
  const listed = {
    name: 'flux_try',
    description: 'What it is for.',
    inputSchema: input,
    _meta: { 'anthropic/alwaysLoad': true },
  };
  expect(await answered({ method: 'tools/list' })).toEqual(said({ result: { tools: [listed] } }));
});

test('it calls a tool and gives back its words, also when that failed', async () => {
  const params = { name: 'flux_try', arguments: { a: 1 } };
  expect(await answered({ method: 'tools/call', params })).toEqual(
    said({ result: { content: [{ type: 'text', text: 'flux_try {"a":1}' }] } }),
  );
  expect(await answered({ method: 'tools/call', params: { name: 'other', arguments: 7 } })).toEqual(
    said({ result: { content: [{ type: 'text', text: 'other 7' }], isError: true } }),
  );
});

test('nothing it is asked is left without an answer', async () => {
  expect(await answered({ method: 'ping' })).toEqual(said({ result: {} }));
  // As a notice has no id, the answer to the request around it gets one.
  expect(await answered({ method: 'notifications/initialized', id: null })).toEqual(
    said({ id: 0, result: {} }),
  );
  const error = { code: -32_601, message: 'method not found' };
  expect(await answered({ method: 'prompts/list' })).toEqual(said({ error }));
});

test('what is for others it leaves alone, and without tools it says that there is no server', async () => {
  const wrote: object[] = [];
  const write = (one: object): void => {
    wrote.push(one);
  };
  const list = { method: 'tools/list', id: 1 };
  expect(toolServer(write, tools).asked(asks(list, 'other'))).toBe(false);
  expect(toolServer(write, tools).asked({ request: { subtype: 'can_use_tool' } })).toBe(false);
  // Claude would wait for ever without an answer.
  claudeQuestions(write, () => {}).asked(asks(list));
  expect(wrote).toMatchObject([{ response: { subtype: 'error' } }]);
  claudeQuestions(write, () => {}, { tools }).asked(asks(list));
  await rounds(2);
  expect(wrote[1]).toMatchObject({ response: { subtype: 'success' } });
});

const callOf = (id: string): object => ({
  method: 'tools/call',
  id: 1,
  params: { name: 'flux_try', arguments: {}, _meta: { 'claudecode/toolUseId': id } },
});

test('a call that a subagent makes is known as such, for as long as it runs', async () => {
  const wrote: object[] = [];
  const by: (boolean | undefined)[] = [];
  const ids: (string | undefined)[] = [];
  const questions = claudeQuestions(
    (one) => {
      wrote.push(one);
    },
    () => {},
    {
      tools: {
        ...tools,
        call: (_, _given, isSubagent, id) => {
          by.push(isSubagent);
          ids.push(id);
          return Promise.resolve({ text: '', failed: false });
        },
      },
    },
  );
  const started = { kind: 'tool-started', tool: 'flux_try', title: '', input: {} } as const;
  questions.seen({ ...started, id: 'main' });
  questions.seen({ ...started, id: 'sub', within: 'task' });
  questions.asked(asks(callOf('main')));
  questions.asked(asks(callOf('sub')));
  questions.seen({ kind: 'tool-ended', id: 'sub', output: '', failed: false });
  questions.asked(asks(callOf('sub')));
  questions.asked(asks({ method: 'tools/call', id: 1, params: { name: 'flux_try' } }));
  await rounds(2);
  expect(by).toEqual([false, true, false, false]);
  // By which the same call is known if it comes twice.
  expect(ids).toEqual(['main', 'sub', 'sub', undefined]);
  expect(wrote).toHaveLength(4);
});
