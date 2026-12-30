// A program that stands in for Pi, for the checks that both agents are held to: `stand-in-pi.ts <options
// of Pi>`. It exchanges lines as the real one was recorded to (`fixtures/pi`), keeps its history as that
// does, loads the file with the tools of Flux, and does what the checks want of an agent.
import { randomUUID } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { parseJson } from '../src/agent/parse-json.ts';
import { record } from '../src/agent/record.ts';
import { benchWords } from './bench-words.ts';

type Message = Readonly<Record<string, unknown>>;
interface Tool {
  readonly name: string;
  readonly execute: (
    call: string,
    given: object,
    signal: AbortSignal,
    update: undefined,
    context: object,
  ) => Promise<{ readonly content: readonly object[] }>;
}

const { values } = parseArgs({
  options: {
    mode: { type: 'string' },
    'session-dir': { type: 'string', default: '' },
    'session-id': { type: 'string', default: '' },
    session: { type: 'string' },
    fork: { type: 'string' },
    extension: { type: 'string' },
  },
});

const say = (message: object): void => {
  console.log(JSON.stringify(message));
};

// One file, or a new one with all that was in the one it is made of.
const folder = values['session-dir'];
const path =
  values.session ?? join(folder, `${String(readdirSync(folder).length)}_${randomUUID()}.jsonl`);
if (values.fork !== undefined) copyFileSync(values.fork, path);
// In place of the time. It goes on after a start with the same history.
const length = (): number => (existsSync(path) ? readFileSync(path, 'utf8').length : 0);
const keep = (line: object): void => {
  if (!existsSync(path)) {
    const header = { type: 'session', version: 3, id: values['session-id'], cwd: process.cwd() };
    appendFileSync(path, `${JSON.stringify(header)}\n`);
  }
  appendFileSync(path, `${JSON.stringify(line)}\n`);
};

const tools = new Map<string, Tool>();
if (values.extension !== undefined) {
  const file: { default: (pi: object) => void } = await import(
    pathToFileURL(values.extension).href
  );
  file.default({ registerTool: (tool: Tool) => tools.set(tool.name, tool) });
}

const model = {
  provider: 'here',
  id: 'large',
  name: 'Large',
  reasoning: true,
  contextWindow: 100_000,
};
const asked = new Map<string, (value: string | undefined) => void>();
const context = {
  ui: {
    input: (title: string, placeholder: string): Promise<string | undefined> => {
      const id = randomUUID();
      const { promise, resolve } = Promise.withResolvers<string | undefined>();
      asked.set(id, resolve);
      say({ type: 'extension_ui_request', id, method: 'input', title, placeholder });
      return promise;
    },
  },
};

let waiting: string[] = [];
let run: AbortController | undefined;
const over = new Set<() => void>();

const queueNow = (): void => {
  say({ type: 'queue_update', steering: waiting, followUp: [] });
};

const hear = (text: string): void => {
  const message = { role: 'user', content: [{ type: 'text', text }], timestamp: length() };
  say({ type: 'message_start', message });
  say({ type: 'message_end', message });
  keep({ type: 'message', id: randomUUID(), message });
};

const answer = async (text: string, signal: AbortSignal): Promise<void> => {
  for (const delta of text.match(/\S+\s*/gu) ?? []) {
    say({ type: 'message_update', assistantMessageEvent: { type: 'text_delta', delta } });
  }
  // About as fast as a real one writes.
  await pause(25);
  const message = {
    role: 'assistant',
    content: [{ type: 'text', text }],
    provider: model.provider,
    model: model.id,
    usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } },
    stopReason: signal.aborted ? 'aborted' : 'stop',
  };
  say({ type: 'message_end', message });
  keep({ type: 'message', id: randomUUID(), message });
};

const callTool = async (toolName: string, args: object, signal: AbortSignal): Promise<void> => {
  const toolCallId = randomUUID();
  say({ type: 'tool_execution_start', toolCallId, toolName, args });
  const tool = tools.get(toolName);
  const result = tool
    ? await tool.execute(toolCallId, args, signal, undefined, context)
    : { content: [{ type: 'text', text: 'a file' }], details: {} };
  await pause(25);
  say({ type: 'tool_execution_end', toolCallId, toolName, result, isError: false });
};

// Reads what waits once a tool is done, one at a time, as Pi does.
const readNext = (): readonly string[] => {
  const [next, ...rest] = waiting;
  if (next === undefined) return [];
  waiting = rest;
  queueNow();
  hear(next);
  return [next];
};

// Writes and uses tools by turns, and gives back all it has read by the end.
const goOn = async (
  read: readonly string[],
  signal: AbortSignal,
  rounds = 5000,
): Promise<readonly string[]> => {
  if (rounds === 0 || signal.aborted || !read.some((text) => benchWords.isLong(text))) return read;
  await answer('I am looking at one more file of the many that there are.', signal);
  if (signal.aborted) return read;
  await callTool('read', { path: 'a-file' }, signal);
  return goOn(signal.aborted ? read : [...read, ...readNext()], signal, rounds - 1);
};

const through = async (first: readonly string[], signal: AbortSignal): Promise<void> => {
  const read = await goOn(first, signal);
  if (signal.aborted || read.length === 0) return;
  if (read.some((text) => benchWords.isGive(text))) {
    await callTool('flux_send_file', benchWords.given, signal);
  }
  await answer(benchWords.answer(read), signal);
  if (!signal.aborted) await through(readNext(), signal);
};

const work = async (first: string): Promise<void> => {
  const ending = new AbortController();
  const { signal } = ending;
  run = ending;
  say({ type: 'agent_start' });
  hear(first);
  await through([first], signal);
  run = undefined;
  say({ type: 'agent_settled', aborted: signal.aborted });
  for (const done of over) done();
  over.clear();
};

const tooSmall = 'Nothing to compact (session too small)';

const answers: Readonly<Record<string, (sent: Message) => object | Promise<object>>> = {
  get_state: () => ({ model, thinkingLevel: 'medium' }),
  get_available_models: () => ({ models: [model] }),
  get_session_stats: () => ({ contextUsage: { tokens: 5000, contextWindow: 100_000 } }),
  set_model: () => ({}),
  set_thinking_level: () => ({}),
  prompt: ({ message }) => {
    if (!run) {
      // After its answer.
      setImmediate(() => void work(String(message)));
      return { disposition: 'started' };
    }
    waiting.push(String(message));
    queueNow();
    return { disposition: 'queued' };
  },
  clear_queue: () => {
    const steering = waiting;
    waiting = [];
    queueNow();
    return { steering, followUp: [] };
  },
  abort: async () => {
    if (!run) return {};
    const { promise, resolve } = Promise.withResolvers<void>();
    over.add(resolve);
    run.abort();
    await promise;
    return {};
  },
};

const reply = async (sent: Message): Promise<void> => {
  const { id, type } = sent;
  const said = { id, type: 'response', command: type };
  const data = await answers[String(type)]?.(sent);
  if (data) say({ ...said, success: true, data });
  else say({ ...said, success: false, error: tooSmall });
};

createInterface({ input: process.stdin }).on('line', (line) => {
  const sent = record(parseJson(line));
  if (sent['type'] !== 'extension_ui_response') {
    void reply(sent);
    return;
  }
  const { value } = sent;
  asked.get(String(sent['id']))?.(typeof value === 'string' ? value : undefined);
});
