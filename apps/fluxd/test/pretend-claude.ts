// Stands in for the running process in the tests of the session on top of it. It answers what it
// is asked as the installed program does, and says what a test tells it to.
import { randomUUID } from 'node:crypto';

import type { AgentEvent, AgreedSignIn } from '../src/agent/agent.ts';
import { agreedSource } from '../src/agent/claude/agreed-source.ts';
import { compactMargin } from '../src/agent/claude/compact-margin.ts';
import { ClaudeSession, type ClaudeSessionParts } from '../src/agent/claude/claude-session.ts';
import { record } from '../src/agent/claude/record.ts';

type Message = Readonly<Record<string, unknown>>;

export interface PretendClaude {
  readonly session: ClaudeSession;
  readonly events: AgentEvent[];
  readonly logged: string[];
  // All it was sent, in order.
  readonly got: Message[];
  // The answers to requests, by subtype. One set to undefined is never answered.
  readonly answers: Record<string, ((request: Message) => object) | undefined>;
  readonly say: (...messages: readonly Message[]) => void;
  readonly die: (reason: string) => void;
  // How often it was told to end.
  readonly endings: () => number;
}

export const ID = 'the-session';
export const totals = (input: number): object => ({
  large: { inputTokens: input, outputTokens: 1, contextWindow: 1_000_000, costBasis: 'list' },
});

export const init: Message = {
  type: 'system',
  subtype: 'init',
  session_id: ID,
  model: 'large',
  apiKeySource: 'none',
};
export const moved = (id: string, state: string): Message => ({
  type: 'command_lifecycle',
  command_uuid: id,
  state,
});
export const said = (text: string, more: Message = {}): Message => ({
  type: 'assistant',
  message: { model: 'large', content: [{ type: 'text', text }], usage: { speed: 'standard' } },
  parent_tool_use_id: null,
  ...more,
});
export const result = (more: Message = {}): Message => ({
  type: 'result',
  subtype: 'success',
  is_error: false,
  terminal_reason: 'completed',
  modelUsage: {},
  ...more,
});
export const aborted = result({ is_error: true, terminal_reason: 'aborted_streaming' });

const nothing = (): object => ({});
const usual = (): PretendClaude['answers'] => ({
  initialize: nothing,
  interrupt: nothing,
  set_model: nothing,
  apply_flag_settings: nothing,
  stop_task: nothing,
  get_context_usage: () => ({ totalTokens: 500, maxTokens: 1_000_000 }),
  get_usage: () => ({ session: { model_usage: {} } }),
  cancel_async_message: () => ({ cancelled: true }),
});

const answerTo = (sent: Message, answers: PretendClaude['answers']): readonly Message[] => {
  const request = record(sent['request']);
  const answer = answers[String(request['subtype'])];
  if (sent['type'] !== 'control_request' || !answer) return [];
  const response = {
    subtype: 'success',
    request_id: sent['request_id'],
    response: answer(request),
  };
  return [{ type: 'control_response', response }];
};

interface PretendOptions {
  readonly read?: readonly string[];
  readonly stopWithinMs?: number;
  readonly agreed?: AgreedSignIn;
  readonly compacts?: Pick<ClaudeSessionParts, 'givenWindow' | 'margin'>;
}

export const pretendClaude = ({
  read,
  stopWithinMs = 60_000,
  agreed = { beside: [] },
  compacts = { givenWindow: undefined, margin: compactMargin() },
}: PretendOptions = {}): PretendClaude => {
  const [events, logged, got]: [AgentEvent[], string[], Message[]] = [[], [], []];
  const gone = Promise.withResolvers<string>();
  let endings = 0;
  const answers = usual();
  const write = (message: object): void => {
    const sent = record(message);
    got.push(sent);
    // Later, as from another process.
    queueMicrotask(() => {
      for (const answer of answerTo(sent, answers)) session.hear(answer);
    });
  };
  const session: ClaudeSession = new ClaudeSession({
    id: ID,
    process: {
      write,
      gone: gone.promise,
      end: () => {
        endings += 1;
        gone.resolve('signal SIGTERM');
        return Promise.resolve();
      },
    },
    read: read && new Set(read),
    agreed: agreedSource(agreed),
    emit: (event) => void events.push(event),
    log: (text) => void logged.push(text),
    stopWithinMs,
    start: { model: 'large' },
    ...compacts,
  });
  return {
    session,
    events,
    logged,
    got,
    answers,
    say: (...messages) => {
      for (const message of messages) session.hear(message);
    },
    die: gone.resolve,
    endings: () => endings,
  };
};

// Sends a message and has Claude open a turn for it.
export const openTurn = (claude: PretendClaude, id: string = randomUUID()): string => {
  claude.session.send({ id, text: 'work' });
  claude.say(moved(id, 'queued'), moved(id, 'started'), init);
  return id;
};
