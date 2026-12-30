// Stands in for a running Pi in the tests of the session on top of it, for the moments that no recording
// can be made to hit. It answers what it is asked as the real one was recorded to, and says what a test
// tells it to.
import type { AgentEvent } from '../src/agent/agent.ts';
import type { GivenLine } from '../src/agent/pi/given-line.ts';
import type { GivenMessages } from '../src/agent/pi/given-messages.ts';
import { PiSession, type PiSessionParts } from '../src/agent/pi/pi-session.ts';
import { record } from '../src/agent/record.ts';

type Message = Readonly<Record<string, unknown>>;

export interface PretendPi {
  readonly session: PiSession;
  readonly events: AgentEvent[];
  readonly logged: string[];
  // All it was sent, in order.
  readonly got: Message[];
  // The answers to requests, by type: an `error`, or else what stands under `data`. One set to undefined
  // is never answered.
  readonly answers: Record<string, ((asked: Message) => object) | undefined>;
  readonly say: (...messages: readonly Message[]) => void;
  readonly die: (reason: string) => void;
  // How often it was told to end.
  readonly endings: () => number;
  // What was written down beside its history.
  readonly given: GivenLine[];
}

const model = (id: string, contextWindow: number): Message => ({
  provider: 'here',
  id,
  name: id,
  reasoning: id !== 'plain',
  contextWindow,
});
const models = [model('large', 100_000), model('small', 1000), model('plain', 100_000)];

export const settled: Message = { type: 'agent_settled', aborted: false };
export const queue = (...steering: readonly string[]): Message => ({
  type: 'queue_update',
  steering,
  followUp: [],
});
let clock = 0;
export const user = (text: string): Message => {
  clock += 1;
  const message = { role: 'user', content: [{ type: 'text', text }], timestamp: clock };
  return { type: 'message_end', message };
};
export const said = (text: string, more: Message = {}): Message => ({
  type: 'message_end',
  message: {
    role: 'assistant',
    provider: 'here',
    model: 'large',
    content: [{ type: 'text', text }],
    usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } },
    stopReason: 'stop',
    ...more,
  },
});

const usual = (): PretendPi['answers'] => ({
  get_state: () => ({ model: models[0], thinkingLevel: 'medium' }),
  get_available_models: () => ({ models }),
  get_session_stats: () => ({ contextUsage: { tokens: 5000, contextWindow: 100_000 } }),
  prompt: () => ({ disposition: 'started' }),
  clear_queue: () => ({ steering: [], followUp: [] }),
  set_model: () => ({}),
  set_thinking_level: () => ({}),
  abort: () => ({}),
  compact: () => ({ tokensBefore: 5000, estimatedTokensAfter: 100 }),
});

const answerTo = (sent: Message, answers: PretendPi['answers']): readonly Message[] => {
  const { id, type } = sent;
  const answer = answers[String(type)]?.(sent);
  if (!answer) return [];
  const isRefusal = 'error' in answer;
  return [
    { id, type: 'response', success: !isRefusal, ...(isRefusal ? answer : { data: answer }) },
  ];
};

// Takes what is written down until it is full.
const paper = (): GivenMessages & { given: GivenLine[]; fill: () => void } => {
  const given: GivenLine[] = [];
  let hasNoRoom = false;
  return {
    given,
    all: () => given,
    add: (line) => {
      if (hasNoRoom) throw new RangeError('no space left');
      given.push(line);
    },
    fill: () => {
      hasNoRoom = true;
    },
  };
};

interface PretendOptions {
  readonly read?: readonly string[];
  readonly stopWithinMs?: number;
  // The disk is full, from the time that it is ready.
  readonly isFull?: boolean;
  readonly start?: Partial<PiSessionParts['start']>;
}

export const pretendPi = async (more: PretendOptions = {}): Promise<PretendPi> => {
  const { read, stopWithinMs = 60_000, isFull = false, start } = more;
  const [events, logged, got]: [AgentEvent[], string[], Message[]] = [[], [], []];
  const written = paper();
  const gone = Promise.withResolvers<string>();
  const endings: string[] = [];
  const answers = usual();
  const write = (message: object): void => {
    const sent = record(message);
    got.push(sent);
    // Later, as from another process.
    queueMicrotask(() => {
      for (const answer of answerTo(sent, answers)) session.hear(answer);
    });
  };
  const session: PiSession = new PiSession({
    process: {
      write,
      gone: gone.promise,
      end: () => {
        endings.push('SIGTERM');
        gone.resolve('signal SIGTERM');
        return Promise.resolve();
      },
    },
    read: read && new Set(read),
    given: written,
    emit: (event) => void events.push(event),
    log: (text) => void logged.push(text),
    stopWithinMs,
    start: { session: 'the-session', model: 'default', ...start },
  });
  await session.ready();
  // What it was asked and said for that is of no use to most tests.
  for (const all of [got, events]) all.length = 0;
  if (isFull) written.fill();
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
    endings: () => endings.length,
    given: written.given,
  };
};
