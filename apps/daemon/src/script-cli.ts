import { guards } from '@flux/protocol';

import { DaemonError } from './daemon-error.ts';
import type { ScriptWaitAnswer } from './script-wait.ts';

// The CLI side of `flux send` and `flux sessions` (ADR 0059's socket), apart from index.ts so it
// runs in tests against a stand-in socket. Each returns the exit code.
//
// `flux send [--wait] [--timeout <minutes>] [--json] <session> [text…]` sends, and with `--wait`
// blocks until the session is idle with nothing pending, asks, ends or is archived
// (script-wait.ts). The last reply goes to stdout, how it went to stderr (or the whole answer as
// JSON on stdout), and the exit code says what a script should do next:
//   0  the session finished its turns, none on an error, and its last report is not `blocked`;
//   1  it did not: it ended, was archived, timed out, or a turn ended on an error (also any
//      refusal, as without `--wait`);
//   2  it needs someone: it asks a question, or its last report is `blocked`.
// `flux sessions [--all] [--json]` lists the sessions (archived ones with `--all`), one per line:
// id, state, harness, repo and title, tab-separated.

const { isRecord, isArrayOf, isString, isBoolean } = guards;

// What the daemon answers a wait with, checked as far as the CLI reads it.
const isAnswer = (v: unknown): v is ScriptWaitAnswer =>
  isRecord(v) &&
  isString(v['outcome']) &&
  isString(v['state']) &&
  (v['reply'] === null || isString(v['reply'])) &&
  (v['report'] === null || (isRecord(v['report']) && isString(v['report']['summary']))) &&
  isArrayOf(v['asks'], isString) &&
  isBoolean(v['error']) &&
  isBoolean(v['dropped']);

export interface ScriptCliIo {
  request: (request: Record<string, unknown>) => Promise<Record<string, unknown>>;
  out: (text: string) => void;
  err: (text: string) => void;
  // The message when no text is given; null when stdin is a terminal, which cannot be read.
  stdin: () => Promise<string> | null;
}

const sendUsage =
  'use: flux send [--wait] [--timeout <minutes>] [--json] <session> [text…] ' +
  '(no text: stdin, not a terminal; --timeout 1–60, default 10)';
const sessionsUsage = 'use: flux sessions [--all] [--json]';

interface SendArgs {
  wait: boolean;
  json: boolean;
  timeoutMs?: number;
  target: string;
  words: string[];
}

const minutes = (text: string | undefined): number => {
  const n = Number(text);
  if (!Number.isInteger(n) || n < 1 || n > 60) throw new DaemonError('bad_params', sendUsage);
  return n * 60_000;
};

// Flags come before the session; everything after it is the message.
const parseSend = (args: readonly string[]): SendArgs => {
  const parsed: Omit<SendArgs, 'target' | 'words'> = { wait: false, json: false };
  let i = 0;
  for (; i < args.length && (args[i] ?? '').startsWith('--'); i += 1) {
    const flag = args[i];
    if (flag === '--wait') parsed.wait = true;
    else if (flag === '--json') parsed.json = true;
    else if (flag === '--timeout') {
      i += 1;
      parsed.timeoutMs = minutes(args[i]);
    } else throw new DaemonError('bad_params', `unknown option ${flag ?? ''}; ${sendUsage}`);
  }
  const [target = '', ...words] = args.slice(i);
  if (target === '') throw new DaemonError('bad_params', sendUsage);
  if (!parsed.wait && (parsed.json || parsed.timeoutMs !== undefined)) {
    throw new DaemonError('bad_params', `--json and --timeout go with --wait; ${sendUsage}`);
  }
  return { ...parsed, target, words };
};

const exitCode = (answer: ScriptWaitAnswer): number => {
  if (answer.outcome === 'asked' || answer.asks.length > 0) return 2;
  if (answer.report?.level === 'blocked') return 2;
  return answer.outcome === 'met' && !answer.error && !answer.dropped ? 0 : 1;
};

const how = (answer: ScriptWaitAnswer): string[] => [
  [
    `${answer.outcome}: ${answer.state}`,
    ...(answer.error ? ['a turn ended on an error'] : []),
    ...(answer.dropped ? ['the message never ran'] : []),
  ].join(', '),
  ...(answer.report === null ? [] : [`report (${answer.report.level}): ${answer.report.summary}`]),
  ...answer.asks.map((ask) => `asks: ${ask}`),
];

const message = async (args: SendArgs, io: ScriptCliIo): Promise<string> => {
  if (args.words.length > 0) return args.words.join(' ');
  const stdin = io.stdin();
  if (stdin === null) throw new DaemonError('bad_params', sendUsage);
  const text = await stdin;
  if (text.trim() === '') throw new DaemonError('bad_params', `nothing to send; ${sendUsage}`);
  return text;
};

const waitFor = async (args: SendArgs, io: ScriptCliIo, seq: unknown): Promise<number> => {
  const timeout = args.timeoutMs === undefined ? {} : { timeoutMs: args.timeoutMs };
  const result = await io.request({
    type: 'script.wait',
    target: args.target,
    after: seq,
    ...timeout,
  });
  if (!isAnswer(result)) throw new DaemonError('internal', 'daemon sent an unreadable answer');
  const answer = result;
  if (args.json) io.out(JSON.stringify({ ...answer, seq }));
  else {
    if (answer.reply !== null) io.out(answer.reply);
    for (const line of how(answer)) io.err(line);
  }
  return exitCode(answer);
};

const send = async (args: readonly string[], io: ScriptCliIo): Promise<number> => {
  const parsed = parseSend(args);
  const text = await message(parsed, io);
  const sent = await io.request({ type: 'script.send', target: parsed.target, text });
  const held = sent['deferred'] === true;
  if (!parsed.wait) {
    io.out(held ? 'held: delivered once the session compacts' : 'sent');
    return 0;
  }
  if (held) io.err('held: delivered once the session compacts');
  return waitFor(parsed, io, sent['seq']);
};

const row = (summary: Record<string, unknown>): string =>
  ['session', 'state', 'harness', 'repo', 'title']
    .map((key) => {
      const value = summary[key];
      return isString(value) ? value.replaceAll(/\p{Cc}/gu, ' ') : '';
    })
    .join('\t');

const sessions = async (args: readonly string[], io: ScriptCliIo): Promise<number> => {
  const unknown = args.find((arg) => arg !== '--all' && arg !== '--json');
  if (unknown !== undefined) {
    throw new DaemonError('bad_params', `unknown option ${unknown}; ${sessionsUsage}`);
  }
  const result = await io.request({ type: 'script.sessions', archived: args.includes('--all') });
  const list = isArrayOf(result['sessions'], isRecord) ? result['sessions'] : [];
  if (args.includes('--json')) io.out(JSON.stringify(list));
  else for (const summary of list) io.out(row(summary));
  return 0;
};

export const scriptCli: {
  send: typeof send;
  sessions: typeof sessions;
  exitCode: typeof exitCode;
} = { send, sessions, exitCode };
