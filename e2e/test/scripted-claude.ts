// Stands in for Claude Code on the PATH of the built fluxd: the least of what fluxd asks of the real
// one, in the shapes of `apps/fluxd/test/fixtures/claude`. It answers each message with "re: " and
// its text, unless its first word is one of those in `scripted-work.ts`.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { scriptedModel } from './scripted-model.ts';
import type { Work } from './scripted-work.ts';
import { workOf } from './scripted-work.ts';

interface Given {
  readonly uuid: string;
  readonly message: { readonly content: string | readonly { readonly text?: string }[] };
}
interface Asked {
  readonly request_id: string;
  readonly request: {
    readonly subtype: string;
    readonly message_uuid?: string;
    readonly model?: string;
  };
}
// What a tool of Flux said.
interface Answered {
  readonly mcp_response: { readonly result: { readonly content: readonly object[] } };
}
type Line =
  | ({ readonly type: 'user' } & Given)
  | ({ readonly type: 'control_request' } & Asked)
  | { readonly type: 'control_response'; readonly response: { readonly response: Answered } };

const args = process.argv.slice(2);
const session = args
  .find((arg) => arg.startsWith('--session-id=') || arg.startsWith('--resume='))
  ?.replace(/^.*?=/u, '');

const say = (message: object): void => {
  process.stdout.write(`${JSON.stringify({ session_id: session, ...message })}\n`);
};
const moved = ({ uuid }: Given, state: string): void => {
  say({ type: 'command_lifecycle', command_uuid: uuid, state });
};

// What it has read, as the real one keeps it. fluxd looks here for what need not be given again,
// and the test for what was read twice.
const history = join(process.env['HOME'] ?? '', '.claude', 'projects', 'made-up');
const remember = (given: Given): void => {
  mkdirSync(history, { recursive: true });
  appendFileSync(
    join(history, `${session}.jsonl`),
    `${JSON.stringify({ type: 'user', cwd: process.cwd(), ...given })}\n`,
  );
};

// Its words, and how many pictures came with them.
const textOf = ({ message: { content } }: Given): string => {
  if (typeof content === 'string') return content;
  const [words, ...pictures] = content;
  return `${words?.text ?? ''} (pictures: ${pictures.length})`;
};

const model = scriptedModel(
  args.find((arg) => arg.startsWith('--model='))?.slice('--model='.length) ?? 'default',
);
const waiting: Given[] = [];
let current: { given: Given; work: Work } | undefined;

const write = (text: string): void => {
  const delta = { type: 'text_delta', text };
  say({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta } });
};
const said = (part: object): void => {
  const message = { model: model.now(), role: 'assistant', content: [part] };
  say({ type: 'assistant', message, parent_tool_use_id: null });
};
const wrote = (text: string): void => {
  said({ type: 'text', text });
};
const make = ({ name, text }: { name: string; text: string }): void => {
  const id = `toolu_${name}`;
  said({ type: 'tool_use', id, name: 'Write', input: { file_path: name, content: text } });
  writeFileSync(join(process.cwd(), name), text);
  const content = [{ tool_use_id: id, type: 'tool_result', content: `File created: ${name}` }];
  say({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null });
};
const givingTool = 'toolu_give';
// Asks Flux to give this file to the person. It goes on once that is answered.
const give = (path: string): void => {
  const tool = 'flux_send_file';
  const input = { path, note: 'As you asked' };
  said({ type: 'tool_use', id: givingTool, name: `mcp__flux__${tool}`, input });
  const call = { 'claudecode/toolUseId': givingTool };
  const params = { name: tool, arguments: input, _meta: call };
  const message = { method: 'tools/call', params, jsonrpc: '2.0', id: 1 };
  const request = { subtype: 'mcp_message', server_name: 'flux', message };
  say({ type: 'control_request', request_id: 'give', request });
};
const end = (given: readonly Given[], how: object): void => {
  current = undefined;
  say({ type: 'result', modelUsage: model.used(), ...how });
  for (const one of given) moved(one, 'completed');
};
const finished = { subtype: 'success', is_error: false, terminal_reason: 'completed' };
const begins = (given: Given): void => {
  remember(given);
  moved(given, 'started');
};
const init = (): void => {
  say({ type: 'system', subtype: 'init', model: model.now(), apiKeySource: 'none' });
};

// Asked for by Flux as a message, and answered with the sizes and no words.
const compact = (given: Given): void => {
  begins(given);
  say({ type: 'system', subtype: 'status', status: 'compacting' });
  say({ type: 'system', subtype: 'status', status: null, compact_result: 'success' });
  init();
  say({ type: 'system', subtype: 'compact_boundary', compact_metadata: model.compact() });
  end([given], { ...finished, num_turns: 0 });
};
const answers = (given: Given, { writes, says, isGiven, before = [] }: Work): void => {
  begins(given);
  init();
  for (const text of before) wrote(text);
  if (writes !== undefined) make(writes);
  if (isGiven !== true) write(says);
};

const next = (): void => {
  const given = current === undefined ? waiting.shift() : undefined;
  if (given === undefined) return;
  const text = textOf(given);
  const work = workOf(text);
  if (text.startsWith('/compact')) compact(given);
  else {
    answers(given, work);
    if (work.begins !== undefined || work.isGiven === true) {
      current = { given, work };
      if (work.isGiven === true) give(work.writes?.name ?? '');
      return;
    }
    wrote(work.says);
    model.use();
    end([given], finished);
  }
  next();
};

// The rest of the turn in which it gave a file.
const wasGiven = ({ mcp_response: { result } }: Answered): void => {
  if (current?.work.isGiven !== true) return;
  const { given, work } = current;
  const content = [{ tool_use_id: givingTool, type: 'tool_result', content: result.content }];
  say({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null });
  write(work.says);
  wrote(work.says);
  model.use();
  end([given], finished);
  next();
};

// One that came in the middle of a turn, and is read in it.
const steered = (): void => {
  if (current?.work.begins !== 'until the next message') return;
  const { given, work } = current;
  const [more] = waiting.splice(0, 1);
  if (more === undefined) return;
  begins(more);
  const says = `${work.says}, and then: ${textOf(more)}`;
  write(says.slice(work.says.length));
  wrote(says);
  model.use();
  end([given, more], finished);
};

// Whether it had not read the message yet.
const drop = (id: string | undefined): boolean => {
  const at = waiting.findIndex(({ uuid }) => uuid === id);
  const [given] = at === -1 ? [] : waiting.splice(at, 1);
  if (given !== undefined) moved(given, 'cancelled');
  return given !== undefined;
};

const replies: Record<string, (request: Asked['request']) => object> = {
  initialize: () => model.offers,
  get_usage: () => ({ session: { model_usage: model.used() } }),
  get_context_usage: model.size,
  set_model: ({ model: name = 'default' }) => model.set(name),
  cancel_async_message: ({ message_uuid: id }) => ({ cancelled: drop(id) }),
};

const answer = ({ request_id, request }: Asked): void => {
  const response = replies[request.subtype]?.(request) ?? {};
  say({ type: 'control_response', response: { subtype: 'success', request_id, response } });
  if (request.subtype !== 'interrupt' || current === undefined) return;
  wrote(current.work.says);
  end([current.given], {
    subtype: 'error_during_execution',
    is_error: true,
    terminal_reason: 'aborted_streaming',
  });
  next();
};

const account = {
  loggedIn: true,
  authMethod: 'claude.ai',
  apiProvider: 'firstParty',
  email: 'somebody@example.com',
  orgId: '00000000-0000-4000-8000-000000000001',
};

if (args.includes('--version')) {
  console.log('2.1.358 (Claude Code)');
} else if (args.includes('auth')) {
  console.log(JSON.stringify(account));
} else {
  // As the real one: a new session needs an id that is not in use, and one to go on with is there.
  // And it reads its settings, or does not start.
  const isThere = existsSync(join(history, `${session}.jsonl`));
  const isAsked = args.some((arg) => arg.startsWith('--resume='));
  if (isThere !== isAsked) throw new TypeError(isThere ? 'this id is in use' : 'no such session');
  const settings = args.find((arg) => arg.startsWith('--settings='))?.slice('--settings='.length);
  JSON.parse(readFileSync(settings ?? '', 'utf8'));
  // It ends when there is no more to read, which is also when fluxd is gone.
  createInterface({ input: process.stdin }).on('line', (text) => {
    const line = JSON.parse(text) as Line;
    if (line.type === 'control_request') {
      answer(line);
      return;
    }
    if (line.type === 'control_response') {
      wasGiven(line.response.response);
      return;
    }
    waiting.push(line);
    moved(line, 'queued');
    steered();
    next();
  });
}
