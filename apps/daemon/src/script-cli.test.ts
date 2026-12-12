import { expect, test } from 'vitest';

import type { ScriptCliIo } from './script-cli.ts';
import { scriptCli } from './script-cli.ts';
import type { ScriptWaitAnswer } from './script-wait.ts';

// `flux send [--wait]` and `flux sessions` against a stand-in socket: what each sends, prints and
// exits with.

const finished: ScriptWaitAnswer = {
  outcome: 'met',
  state: 'idle',
  reply: 'cleared',
  report: { level: 'done', summary: 'status: cleared / needs: none / next: nothing' },
  asks: [],
  error: false,
  dropped: false,
};

const rig = (
  answers: Record<string, Record<string, unknown>> = {},
  stdin: string | null = null,
) => {
  const sent: Record<string, unknown>[] = [];
  const out: string[] = [];
  const err: string[] = [];
  const io: ScriptCliIo = {
    request: (request) => {
      sent.push(request);
      return Promise.resolve(answers[String(request['type'])] ?? { seq: 9 });
    },
    out: (text) => {
      out.push(text);
    },
    err: (text) => {
      err.push(text);
    },
    stdin: () => (stdin === null ? null : Promise.resolve(stdin)),
  };
  return { io, sent, out, err };
};

test('a send without --wait sends and exits 0, as before', async () => {
  const r = rig();
  expect(await scriptCli.send(['s1', 'disk', 'at', '91%'], r.io)).toBe(0);
  expect(r.sent).toEqual([{ type: 'script.send', target: 's1', text: 'disk at 91%' }]);
  expect(r.out).toEqual(['sent']);
});

test('--wait waits from the send, prints the reply, and says how it went on stderr', async () => {
  const r = rig({ 'script.wait': { ...finished } }, 'from stdin');
  expect(await scriptCli.send(['--wait', '--timeout', '30', 's1'], r.io)).toBe(0);
  expect(r.sent).toEqual([
    { type: 'script.send', target: 's1', text: 'from stdin' },
    { type: 'script.wait', target: 's1', after: 9, timeoutMs: 30 * 60_000 },
  ]);
  expect(r.out).toEqual(['cleared']);
  expect(r.err).toEqual([
    'met: idle',
    'report (done): status: cleared / needs: none / next: nothing',
  ]);
});

test.each([
  ['a finished turn', {}, 0],
  ['a turn ended on an error', { error: true }, 1],
  ['an ended session', { outcome: 'ended', state: 'ended' }, 1],
  ['an archived one', { outcome: 'archived' }, 1],
  ['a timeout', { outcome: 'timeout', state: 'running' }, 1],
  ['a question', { outcome: 'asked', state: 'waiting_user', asks: ['delete?'] }, 2],
  ['a blocked report', { report: { level: 'blocked', summary: 'needs: a key' } }, 2],
  ['a question still open when it went idle', { asks: ['delete?'] }, 2],
  ['a message that never ran', { dropped: true, reply: null }, 1],
] as const)('%s exits %i', async (_, change, code) => {
  const r = rig({ 'script.wait': { ...finished, ...change } });
  expect(await scriptCli.send(['--wait', 's1', 'go'], r.io)).toBe(code);
});

test('--json prints the whole answer and nothing on stderr', async () => {
  const r = rig({ 'script.wait': { ...finished, asks: ['delete?'], outcome: 'asked' } });
  expect(await scriptCli.send(['--wait', '--json', 's1', 'go'], r.io)).toBe(2);
  expect(JSON.parse(r.out.join(''))).toMatchObject({ outcome: 'asked', asks: ['delete?'], seq: 9 });
  expect(r.err).toEqual([]);
});

test('a message that never ran says so on stderr', async () => {
  const r = rig({ 'script.wait': { ...finished, reply: null, report: null, dropped: true } });
  await scriptCli.send(['--wait', 's1', 'go'], r.io);
  expect(r.out).toEqual([]);
  expect(r.err).toEqual(['met: idle, the message never ran']);
});

test('a send held for a compaction still waits, and says it was held', async () => {
  const r = rig({ 'script.send': { seq: 4, deferred: true }, 'script.wait': { ...finished } });
  expect(await scriptCli.send(['--wait', 's1', 'go'], r.io)).toBe(0);
  expect(r.sent[1]).toMatchObject({ after: 4 });
  expect(r.err[0]).toBe('held: delivered once the session compacts');
});

test.each([
  [[]],
  [['--wait']],
  [['--soon', 's1', 'go']],
  [['--wait', '--timeout', '61', 's1', 'go']],
  [['--wait', '--timeout', 'x', 's1', 'go']],
  [['--json', 's1', 'go']],
  [['s1']],
])('%j is refused with the usage before anything is sent', async (args) => {
  const r = rig();
  await expect(scriptCli.send(args, r.io)).rejects.toThrow(/use: flux send/u);
  expect(r.sent).toEqual([]);
});

test('an answer the CLI cannot read is an error, not a guess', async () => {
  const r = rig({ 'script.wait': { outcome: 'met' } });
  await expect(scriptCli.send(['--wait', 's1', 'go'], r.io)).rejects.toThrow(/unreadable/u);
});

test('sessions lists one tab-separated row each; --all asks for archived ones too', async () => {
  const sessions = [
    {
      session: 's1',
      state: 'idle',
      harness: 'claude',
      repo: '/r/flux',
      title: 'fix\tthe\r\nbug\u001B',
    },
    { session: 's2', state: 'running', harness: 'pi', repo: '/r/x', title: 't' },
  ];
  const r = rig({ 'script.sessions': { sessions } });
  expect(await scriptCli.sessions([], r.io)).toBe(0);
  expect(r.out).toEqual(['s1\tidle\tclaude\t/r/flux\tfix the  bug ', 's2\trunning\tpi\t/r/x\tt']);
  await scriptCli.sessions(['--all', '--json'], r.io);
  expect(r.sent.at(-1)).toEqual({ type: 'script.sessions', archived: true });
  expect(JSON.parse(String(r.out[2]))).toEqual(sessions);
  await expect(scriptCli.sessions(['--archived'], r.io)).rejects.toThrow(/use: flux sessions/u);
});
