// Stands in for Claude Code on the PATH of the built fluxd: the least of what fluxd asks of the real
// one, in the shapes of `apps/fluxd/test/fixtures/claude`. It answers each message with "re: " and
// its text, unless its first word is one of those in `scripted-work.ts`, or it holds orders as in
// `scripted-orders.ts`: then it uses the tools of Flux.
import { existsSync, readFileSync, rmSync, unwatchFile, watchFile, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

import { scriptedHistory } from './scripted-history.ts';
import { scriptedModel } from './scripted-model.ts';
import { scriptedOrders } from './scripted-orders.ts';
import type { Order } from './scripted-orders.ts';
import type { ToolAnswer } from './scripted-tools.ts';
import { scriptedTools } from './scripted-tools.ts';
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
interface Answered {
  readonly request_id: string;
  readonly response: ToolAnswer;
}
type Line =
  | ({ readonly type: 'user' } & Given)
  | ({ readonly type: 'control_request' } & Asked)
  | { readonly type: 'control_response'; readonly response: Answered };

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

const history = scriptedHistory(session);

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
  // Of letters, digits and `_`, as those of Claude Code are: fluxd keeps nothing of a call with another one.
  const id = `toolu_${name.replaceAll(/\W/gu, '_')}`;
  said({ type: 'tool_use', id, name: 'Write', input: { file_path: name, content: text } });
  writeFileSync(join(process.cwd(), name), text);
  const content = [{ tool_use_id: id, type: 'tool_result', content: `File created: ${name}` }];
  say({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null });
};
const tools = scriptedTools({ say, said, history });
const end = (given: readonly Given[], how: object): void => {
  current = undefined;
  say({ type: 'result', modelUsage: model.used(), ...how });
  for (const one of given) moved(one, 'completed');
};
const finished = { subtype: 'success', is_error: false, terminal_reason: 'completed' };
const begins = (given: Given): void => {
  history.remember(given);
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

const finish = (given: Given, says: string): void => {
  wrote(says);
  model.use();
  end([given], finished);
};

// As in `limit.jsonl`: said by itself, then as the end of a turn that is called a success and is none.
const runOut = (given: Given, says: string): void => {
  const limit = { status: 'rejected', resetsAt: 1_900_000_000, rateLimitType: 'five_hour' };
  say({ type: 'rate_limit_event', rate_limit_info: limit });
  wrote(says);
  const refused = { api_error_status: 429, api_error: 'usage_limit_reached', result: says };
  current = undefined;
  const how = { subtype: 'success', is_error: true, terminal_reason: 'api_error', ...refused };
  say({ type: 'result', modelUsage: model.used(), ...how });
  moved(given, 'cancelled');
};

// Each after the one before. Gives what was refused.
const carryOut = async ([order, ...rest]: readonly Order[]): Promise<string[]> => {
  if (order === undefined) return [];
  const refused = await tools.carryOut(order);
  return [...(refused === undefined ? [] : [refused]), ...(await carryOut(rest))];
};

// A turn in which it uses the tools of Flux, and says what it has to say after that.
const withTools = async (
  given: Given,
  { says, writes, isGiven }: Work,
  orders: readonly Order[],
): Promise<void> => {
  if (isGiven === true) {
    await tools.call('flux_send_file', { path: writes?.name, note: 'As you asked' });
  }
  const all = [says, ...(await carryOut(orders))].join('\n\n');
  // It was stopped meanwhile.
  if (current?.given !== given) return;
  write(all);
  finish(given, all);
  next();
};

// Ends the turn of this message once the box lets it.
const letGo = join(process.env['HOME'] ?? '', '.claude', 'made-up-go');
const waitFor = (given: Given, goOn: () => void): void => {
  watchFile(letGo, { interval: 50, persistent: false }, () => {
    // It is told once too that the file is not there yet.
    if (!existsSync(letGo)) return;
    unwatchFile(letGo);
    rmSync(letGo);
    // It was stopped meanwhile.
    if (current?.given !== given) return;
    goOn();
    next();
  });
};

// As in `steer.jsonl`: what came while the tool ran is read right after it, and the turn goes on.
const runTool = (given: Given, says: string): void => {
  const id = `toolu_${given.uuid.replaceAll('-', '_')}`;
  said({ type: 'tool_use', id, name: 'Bash', input: { command: 'make' } });
  waitFor(given, () => {
    const content = [{ tool_use_id: id, type: 'tool_result', content: 'made', is_error: false }];
    say({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null });
    const more = waiting.splice(0);
    for (const one of more) begins(one);
    wrote([says, ...more.map((one) => `read in it: ${textOf(one)}`)].join('\n\n'));
    model.use();
    end([given, ...more], finished);
  });
};

// The orders in a message, or what it was told to do once it is woken: that it does the first time.
const ordersIn = (text: string): { work: Work; orders: readonly Order[] } => {
  const told = scriptedOrders.told(text);
  if (!told.isWake) {
    const isBare = told.words === '' && told.orders.length > 0;
    return { work: isBare ? { says: 'I did that.' } : workOf(told.words), orders: told.orders };
  }
  const before = history.read();
  const isFirst = !before.some((one) => scriptedOrders.told(one).isWake);
  const { orders, words } = scriptedOrders.whenWoken(isFirst ? before : []);
  return { work: { says: words === '' ? 'I have read the reports.' : words }, orders };
};

const next = (): void => {
  const given = current === undefined ? waiting.shift() : undefined;
  if (given === undefined) return;
  const text = textOf(given);
  if (text.startsWith('/compact')) {
    compact(given);
    next();
    return;
  }
  const { work, orders } = ordersIn(text);
  begins(given);
  init();
  if (work.isOut === true) {
    runOut(given, work.says);
    next();
    return;
  }
  for (const one of work.before ?? []) wrote(one);
  if (work.writes !== undefined) make(work.writes);
  for (const name of work.thenWrites ?? []) make({ name, text: 'one' });
  const usesTools = work.isGiven === true || orders.length > 0;
  if (!usesTools && work.begins !== 'in a tool') write(work.says);
  if (work.begins === undefined && !usesTools) {
    finish(given, work.says);
    next();
    return;
  }
  current = { given, work };
  if (work.begins === 'until the box lets it') {
    waitFor(given, () => {
      finish(given, work.says);
    });
  }
  if (work.begins === 'in a tool') runTool(given, work.says);
  if (usesTools) void withTools(given, work, orders);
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

const otherSignIn = join(process.env['HOME'] ?? '', '.claude', 'made-up-sign-in');
const account = {
  loggedIn: true,
  authMethod: 'claude.ai',
  apiProvider: 'firstParty',
  // Another one, once somebody has signed in to that (`made-up-box.ts`).
  ...(existsSync(otherSignIn)
    ? { email: readFileSync(otherSignIn, 'utf8'), orgId: '00000000-0000-4000-8000-000000000002' }
    : { email: 'somebody@example.com', orgId: '00000000-0000-4000-8000-000000000001' }),
};

if (args.includes('--version')) {
  console.log('2.1.358 (Claude Code)');
} else if (args.includes('auth')) {
  console.log(JSON.stringify(account));
} else {
  // As the real one: a new session needs an id that is not in use, and one to go on with is there.
  // And it reads its settings, or does not start.
  const isThere = history.isThere();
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
      tools.answered(line.response.request_id, line.response.response);
      return;
    }
    waiting.push(line);
    moved(line, 'queued');
    steered();
    next();
  });
}
