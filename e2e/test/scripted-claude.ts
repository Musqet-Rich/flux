// Stands in for Claude Code on the PATH of the built fluxd: the least of what fluxd asks of the real
// one, in the shapes of `apps/fluxd/test/fixtures/claude`. It answers each message with "re: " and
// its text. One that begins with "wait" it only begins to answer, until it is stopped or gone.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

interface Given {
  readonly uuid: string;
  readonly message: { readonly content: string };
}
interface Asked {
  readonly request_id: string;
  readonly request: { readonly subtype: string; readonly message_uuid?: string };
}
type Line = ({ readonly type: 'user' } & Given) | ({ readonly type: 'control_request' } & Asked);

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

const waiting: Given[] = [];
let current: Given | undefined;

const write = (text: string): void => {
  const delta = { type: 'text_delta', text };
  say({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta } });
};
const wrote = (text: string): void => {
  const message = { model: 'made-up', role: 'assistant', content: [{ type: 'text', text }] };
  say({ type: 'assistant', message, parent_tool_use_id: null });
};
const end = (given: Given, how: object): void => {
  current = undefined;
  say({ type: 'result', modelUsage: {}, ...how });
  moved(given, 'completed');
};

const next = (): void => {
  const given = current === undefined ? waiting.shift() : undefined;
  if (given === undefined) return;
  current = given;
  remember(given);
  moved(given, 'started');
  say({ type: 'system', subtype: 'init', model: 'made-up', apiKeySource: 'none' });
  const { content } = given.message;
  if (content.startsWith('wait')) {
    write(`begun: ${content}`);
    return;
  }
  write(`re: ${content}`);
  wrote(`re: ${content}`);
  end(given, { subtype: 'success', is_error: false, terminal_reason: 'completed' });
  next();
};

// Whether it had not read the message yet.
const drop = (id: string | undefined): boolean => {
  const at = waiting.findIndex(({ uuid }) => uuid === id);
  const [given] = at === -1 ? [] : waiting.splice(at, 1);
  if (given !== undefined) moved(given, 'cancelled');
  return given !== undefined;
};

const answers: Record<string, (request: Asked['request']) => object> = {
  get_usage: () => ({ session: { model_usage: {} } }),
  get_context_usage: () => ({ totalTokens: 1000, maxTokens: 200_000 }),
  cancel_async_message: ({ message_uuid: id }) => ({ cancelled: drop(id) }),
};

const answer = ({ request_id, request }: Asked): void => {
  const response = answers[request.subtype]?.(request) ?? {};
  say({ type: 'control_response', response: { subtype: 'success', request_id, response } });
  if (request.subtype !== 'interrupt' || current === undefined) return;
  wrote(`begun: ${current.message.content}`);
  end(current, {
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
    waiting.push(line);
    moved(line, 'queued');
    next();
  });
}
