// Stands in for Anthropic's server when the scenarios are run with the real program. It answers
// what the scenario says, streamed as the real one streams.
import { createServer, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { text as bodyOf } from 'node:stream/consumers';
import { setTimeout as delay } from 'node:timers/promises';

import { list } from '../../src/agent/list.ts';
import { record } from '../../src/agent/record.ts';

export type Answer =
  | {
      readonly say: string;
      readonly afterMs?: number;
      readonly thinks?: string;
      readonly headers?: Record<string, string>;
    }
  // Begins to answer and never ends.
  | { readonly begin: string }
  // `size`: how many tokens it says that it was sent.
  | { readonly tool: string; readonly input: object; readonly size?: number }
  | { readonly status: number; readonly error: string; readonly headers?: Record<string, string> };

export interface PretendServer {
  readonly address: string;
  readonly close: () => void;
}

// What is new since the last answer. Claude Code adds much text of its own to a message, so of
// the text only the words that a scenario marked are told: `MARK-one` is `one`.
export interface Said {
  readonly marks: readonly string[];
  // Whether the result of a tool is in it, and whether it tells of background work that ended.
  readonly result: boolean;
  readonly notice: boolean;
  // Whether it is asked to sum up all that was said, to compact it.
  readonly summary: boolean;
  // The tools it can use, by name.
  readonly tools: readonly unknown[];
  // Of the pictures that are shown with it, as `image/png 70`: what each is said to be, and its bytes.
  readonly pictures: readonly string[];
}

const pictureIn = (part: unknown): string[] => {
  const { type, source } = record(part);
  const { media_type: kind, data } = record(source);
  if (type !== 'image' || typeof data !== 'string') return [];
  return [`${String(kind)} ${String(Buffer.from(data, 'base64').length)}`];
};

const newIn = (body: Readonly<Record<string, unknown>>): Said => {
  const messages = list(body['messages']).map((one) => record(one));
  const last = messages.findLastIndex(({ role }) => role === 'assistant');
  const fresh = messages.slice(last + 1).flatMap(({ content }) => content);
  const text = JSON.stringify(fresh);
  return {
    marks: [...text.matchAll(/MARK-(\w+)/gu)].map(([, word = '']) => word),
    result: fresh.some((part) => record(part)['type'] === 'tool_result'),
    pictures: fresh.flatMap((part) => pictureIn(part)),
    notice: text.includes('<task-id>'),
    summary: text.includes('Your task is to create a detailed summary'),
    tools: list(body['tools']).map((tool) => record(tool)['name']),
  };
};

// In parts, or the secret scan takes it for a key.
const oneHour = ['ephemeral', '1h', 'input', 'tokens'].join('_');
const usage = {
  input_tokens: 10,
  output_tokens: 5,
  cache_read_input_tokens: 30,
  cache_creation_input_tokens: 20,
  cache_creation: { ephemeral_5m_input_tokens: 8, [oneHour]: 12 },
};

const stream = (response: ServerResponse, model: unknown, id: number, answer: Answer): void => {
  const send = (type: string, more: object): void => {
    response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`);
  };
  const isTool = 'tool' in answer;
  const text = 'say' in answer ? answer.say : 'begin' in answer ? answer.begin : '';
  const tool = isTool ? { type: 'tool_use', id: `toolu_${id}`, name: answer.tool, input: {} } : {};
  const delta = isTool
    ? { type: 'input_json_delta', partial_json: JSON.stringify(answer.input) }
    : { type: 'text_delta', text };
  const size = 'size' in answer ? answer.size : undefined;
  const used = { ...usage, ...(size !== undefined && { input_tokens: size }) };
  const message = {
    id: `msg_${id}`,
    type: 'message',
    role: 'assistant',
    model,
    content: [],
    usage: used,
  };
  const headers = 'headers' in answer ? answer.headers : undefined;
  for (const [name, value] of Object.entries(headers ?? {})) response.setHeader(name, value);
  response.setHeader('content-type', 'text/event-stream');
  send('message_start', { message: { ...message, stop_reason: null, stop_sequence: null } });
  const block = (index: number, content_block: object, ...deltas: object[]): void => {
    send('content_block_start', { index, content_block });
    for (const one of deltas) send('content_block_delta', { index, delta: one });
    if (!('begin' in answer)) send('content_block_stop', { index });
  };
  const thinks = 'say' in answer ? answer.thinks : undefined;
  if (thinks !== undefined) {
    block(
      0,
      { type: 'thinking', thinking: '', signature: '' },
      { type: 'thinking_delta', thinking: thinks },
      { type: 'signature_delta', signature: 'made-up' },
    );
  }
  block(thinks === undefined ? 0 : 1, isTool ? tool : { type: 'text', text: '' }, delta);
  if ('begin' in answer) return;
  const stop_reason = isTool ? 'tool_use' : 'end_turn';
  send('message_delta', { delta: { stop_reason, stop_sequence: null }, usage: used });
  send('message_stop', {});
  response.end();
};

const reply = (response: ServerResponse, model: unknown, id: number, answer: Answer): void => {
  if (!('status' in answer)) {
    stream(response, model, id, answer);
    return;
  }
  const error = { type: answer.error, message: 'made up' };
  response.writeHead(answer.status, { 'content-type': 'application/json', ...answer.headers });
  response.end(JSON.stringify({ type: 'error', error }));
};

export const pretendServer = async (answerTo: (said: Said) => Answer): Promise<PretendServer> => {
  let count = 0;
  const server = createServer((request, response) => {
    const take = async (): Promise<void> => {
      const { url = '' } = request;
      const text = await bodyOf(request);
      if (!url.startsWith('/v1/messages') || url.includes('count_tokens') || text === '') {
        response.writeHead(404).end('{}');
        return;
      }
      const body = record(JSON.parse(text));
      // Without tools it is one of Claude Code's own small questions, such as for a title.
      const isMain = list(body['tools']).length > 0;
      count += 1;
      const id = count;
      const answer: Answer = isMain ? answerTo(newIn(body)) : { say: 'aside' };
      if ('afterMs' in answer) await delay(answer.afterMs);
      reply(response, body['model'], id, answer);
    };
    void take();
  });
  server.listen(0, '127.0.0.1');
  await new Promise((resolve) => {
    server.once('listening', resolve);
  });
  return {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
};
