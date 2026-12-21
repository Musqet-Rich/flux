import { getEventListeners } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import type { Server } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { operatorTools } from '../operator-tools.ts';
import { prTools } from '../pr-tools.ts';
import { reportTool } from '../report-tool.ts';
import type { PiExtensionApi } from './flux-pi-extension.ts';
import fluxPiExtension from './flux-pi-extension.ts';

// The extension registers the Flux tools with pi and forwards each call over the control
// socket. The socket end is a tiny server here; the real one is create-control-socket.ts, and
// the wire it speaks is the one flux-mcp.ts uses (ADR 0008).

type Tool = Parameters<PiExtensionApi['registerTool']>[0];

const seen: unknown[] = [];
let server: Server | null = null;
const savedEnv = { ...process.env };

// An ask-tool switch inherited from the shell running the tests must not hide flux_ask.
beforeEach(() => {
  delete process.env['FLUX_ASK_TOOL'];
  delete process.env['FLUX_REPORT_TOOL'];
});

afterEach(() => {
  server?.close();
  server = null;
  seen.length = 0;
  process.env = { ...savedEnv };
});

// One line in, one line out; `reply` decides what the daemon says.
const listen = (reply: (request: unknown) => string): Promise<string> =>
  new Promise((resolve) => {
    const path = join(mkdtempSync(join(tmpdir(), 'flux-ext-')), 'c.sock');
    server = createServer((socket) => {
      // An aborted extension hangs up on us mid-request; that is expected, not a failure.
      socket.on('error', () => {});
      let buffer = '';
      socket.on('data', (chunk: Buffer) => {
        buffer += chunk.toString();
        const end = buffer.indexOf('\n');
        if (end === -1) return;
        const request: unknown = JSON.parse(buffer.slice(0, end));
        seen.push(request);
        const answer = reply(request);
        // An empty reply is a daemon that stays silent: the connection is left open.
        if (answer !== '') socket.end(answer);
      });
    });
    server.listen(path, () => {
      resolve(path);
    });
  });

const tools = (): Record<string, Tool> => {
  const registered: Record<string, Tool> = {};
  fluxPiExtension({
    registerTool: (definition) => {
      registered[definition.name] = definition;
    },
  });
  return registered;
};

// One registered tool, failing loudly when it is not.
const tool = (name: string): Tool =>
  tools()[name] ?? expect.unreachable(`${name} is not registered`);

test('registers the Flux tools with JSON schemas pi can show the model', () => {
  const registered = tools();
  expect(Object.keys(registered)).toEqual([
    'flux_ask',
    'flux_notify',
    'flux_choices',
    'flux_push',
    'flux_pr',
    'flux_pr_wait',
  ]);
  expect(registered['flux_ask']?.parameters).toMatchObject({
    type: 'object',
    required: ['question'],
  });
  expect(registered['flux_notify']?.parameters).toMatchObject({
    type: 'object',
    properties: { push: { type: 'boolean' }, urgent: { type: 'boolean' } },
    required: ['summary', 'level'],
  });
  expect(registered['flux_ask']?.promptGuidelines[0]).toContain('flux_ask');
  // The PR tools carry flux-mcp.ts's names, descriptions and schemas (pr-tools.ts), plus pi's own.
  const [status, wait] = prTools.definitions;
  expect(registered['flux_pr']).toMatchObject({
    description: status?.description,
    parameters: status?.inputSchema,
  });
  expect(registered['flux_pr_wait']).toMatchObject({
    description: wait?.description,
    parameters: wait?.inputSchema,
  });
  expect(registered['flux_pr']?.promptGuidelines[0]).toContain('flux_pr');
  expect(registered['flux_pr_wait']?.promptGuidelines[0]).toContain('flux_pr_wait');
  expect(registered['flux_pr_wait']?.promptGuidelines[1]).toContain('background: true');
  expect(registered['flux_pr_wait']?.label).toBe('Wait on a pull request');
});

test('with FLUX_ASK_TOOL=off (the ask-tool switch) flux_ask is not registered', () => {
  process.env['FLUX_ASK_TOOL'] = 'off';
  expect(Object.keys(tools())).toEqual([
    'flux_notify',
    'flux_choices',
    'flux_push',
    'flux_pr',
    'flux_pr_wait',
  ]);
});

// ADR 0063 § 4: the daemon sets FLUX_REPORT_TOOL=on for a session with a manager (for-agent.ts).
test("with FLUX_REPORT_TOOL=on flux_report is registered with flux-mcp.ts's schema", () => {
  expect(Object.keys(tools())).not.toContain('flux_report');
  process.env['FLUX_REPORT_TOOL'] = 'yes';
  expect(Object.keys(tools())).not.toContain('flux_report');
  process.env['FLUX_REPORT_TOOL'] = 'on';
  expect(tool('flux_report')).toMatchObject({
    description: reportTool.definition.description,
    parameters: reportTool.definition.inputSchema,
  });
  expect(tool('flux_report').promptGuidelines[0]).toContain('flux_report');
  // A managed session gets neither of a top-level one's calls to the operator (ADR 0063 § 3).
  expect(Object.keys(tools())).not.toContain('flux_choices');
  expect(Object.keys(tools())).not.toContain('flux_push');
});

// ADR 0063 § 3: a top-level session (no FLUX_REPORT_TOOL) gets flux_choices and flux_push, with
// operator-tools.ts's names, descriptions and schemas.
test('flux_choices and flux_push carry the shared definitions and forward their calls', async () => {
  const [choices, push] = operatorTools.definitions;
  expect(tool('flux_choices')).toMatchObject({
    description: choices?.description,
    parameters: choices?.inputSchema,
    label: 'Offer quick replies',
  });
  expect(tool('flux_push')).toMatchObject({ description: push?.description });
  expect(tool('flux_push').promptGuidelines[0]).toContain('flux_push');
  process.env['FLUX_SESSION'] = 's1';
  process.env['FLUX_CONTROL_SOCKET'] = await listen((request) =>
    JSON.stringify({
      ok: true,
      result: { pushed: (request as { text?: string }).text !== 'again' },
    }).concat('\n'),
  );
  const shown = await tool('flux_choices').execute('t1', { options: ['Yes', 'No'] });
  expect(shown.content[0]?.text).toBe('Choices shown.');
  expect((await tool('flux_push').execute('t2', { text: 'down' })).content[0]?.text).toBe(
    'Pushed.',
  );
  const held = await tool('flux_push').execute('t3', { text: 'again' });
  expect(held.content[0]?.text).toContain('Not pushed');
  expect(seen).toEqual([
    { type: 'choices', session: 's1', options: ['Yes', 'No'] },
    { type: 'push', session: 's1', text: 'down' },
    { type: 'push', session: 's1', text: 'again' },
  ]);
  await expect(tool('flux_choices').execute('t4', { options: [] })).rejects.toThrow('options must');
  await expect(tool('flux_push').execute('t5', { text: '' })).rejects.toThrow(
    'text is required, at most 500',
  );
  expect(seen).toHaveLength(3);
});

test('flux_report sends the typed report and refuses a bad kind before connecting', async () => {
  process.env['FLUX_REPORT_TOOL'] = 'on';
  process.env['FLUX_SESSION'] = 'b1';
  process.env['FLUX_CONTROL_SOCKET'] = await listen(() => '{"ok":true,"result":{}}\n');
  const report = { kind: 'question', status: 'which DB?', needs: 'operator', next: 'wait' };
  const result = await tool('flux_report').execute('t1', report);
  expect(result.content[0]?.text).toBe('Reported.');
  expect(seen).toEqual([{ type: 'report', session: 'b1', ...report }]);
  await expect(tool('flux_report').execute('t2', { ...report, kind: 'info' })).rejects.toThrow(
    'kind must be one of',
  );
  expect(seen).toHaveLength(1);
});

test('flux_ask blocks on the daemon and returns the answer; flux_notify returns at once', async () => {
  // The daemon answers a notify with `{}`; the extension ignores the result either way.
  process.env['FLUX_CONTROL_SOCKET'] = await listen(
    () => `${JSON.stringify({ ok: true, result: { answer: 'blue' } })}\n`,
  );
  process.env['FLUX_SESSION'] = 's1';
  const registered = tools();
  const ask = await registered['flux_ask']?.execute('t1', {
    question: 'Red or blue?',
    options: ['red', 'blue'],
  });
  expect(ask).toEqual({ content: [{ type: 'text', text: 'blue' }], details: {} });
  const notify = await registered['flux_notify']?.execute('t2', { summary: 'done', level: 'done' });
  expect(notify).toEqual({ content: [{ type: 'text', text: 'noted' }], details: {} });
  const loose = await registered['flux_notify']?.execute('t3', { summary: 'hm', level: 'loud' });
  expect(loose).toEqual({ content: [{ type: 'text', text: 'noted' }], details: {} });
  await registered['flux_notify']?.execute('t4', { summary: 'stuck', level: 'info', push: true });
  expect(seen).toEqual([
    { type: 'ask', session: 's1', question: 'Red or blue?', options: ['red', 'blue'] },
    { type: 'notify', session: 's1', summary: 'done', level: 'done' },
    { type: 'notify', session: 's1', summary: 'hm', level: 'info' },
    { type: 'notify', session: 's1', summary: 'stuck', level: 'info', push: true },
  ]);
});

// One turn's signal is handed to every call in it: a call that settles stops listening on it, so
// many calls in one turn leave nothing behind (Node warns past 10 listeners).
test('calls that settle leave no abort listener on the turn signal', async () => {
  process.env['FLUX_CONTROL_SOCKET'] = await listen(
    () => `${JSON.stringify({ ok: true, result: { answer: 'yes' } })}\n`,
  );
  const ask = tool('flux_ask');
  const turn = new AbortController();
  await Array.from({ length: 12 }).reduce<Promise<void>>(async (before) => {
    await before;
    await ask.execute('t', { question: 'again?' }, turn.signal);
  }, Promise.resolve());
  expect(seen).toHaveLength(12);
  expect(getEventListeners(turn.signal, 'abort')).toHaveLength(0);
});

// A manager's answer (ADR 0042 § 9) is prefixed so the model knows the operator did not give it.
test('flux_ask says when a manager session answered rather than the operator', async () => {
  process.env['FLUX_CONTROL_SOCKET'] = await listen(
    () =>
      `${JSON.stringify({ ok: true, result: { answer: 'blue', by: 'device', manager: 'm1' } })}\n`,
  );
  process.env['FLUX_SESSION'] = 's1';
  const ask = await tools()['flux_ask']?.execute('t1', { question: 'Red or blue?' });
  expect(ask).toEqual({
    content: [{ type: 'text', text: 'Answered by manager session m1, not the operator: blue' }],
    details: {},
  });
});

test('bad arguments and daemon failures are thrown, which pi reports to the model as errors', async () => {
  process.env['FLUX_CONTROL_SOCKET'] = await listen(
    () => `${JSON.stringify({ ok: false, error: 'no such session' })}\n`,
  );
  const registered = tools();
  await expect(registered['flux_ask']?.execute('t', {})).rejects.toThrow('question is required');
  await expect(registered['flux_notify']?.execute('t', {})).rejects.toThrow('summary is required');
  await expect(registered['flux_ask']?.execute('t', { question: 'x' })).rejects.toThrow(
    'no such session',
  );
  process.env['FLUX_CONTROL_SOCKET'] = await listen(() => 'not json\n');
  await expect(tools()['flux_ask']?.execute('t', { question: 'x' })).rejects.toThrow(
    'unreadable reply',
  );
  process.env['FLUX_CONTROL_SOCKET'] = await listen(() => ' ');
  await expect(tools()['flux_ask']?.execute('t', { question: 'x' })).rejects.toThrow(
    'closed without replying',
  );
  process.env['FLUX_CONTROL_SOCKET'] = join(tmpdir(), 'flux-no-such.sock');
  await expect(tools()['flux_ask']?.execute('t', { question: 'x' })).rejects.toThrow('unreachable');
});

test('aborting the signal while flux_ask waits hangs up on the daemon and fails the call', async () => {
  // A daemon that never answers: the ask is settled only by the abort.
  process.env['FLUX_CONTROL_SOCKET'] = await listen(() => '');
  const controller = new AbortController();
  const registered = tools();
  const closed = new Promise<void>((resolve) => {
    server?.on('connection', (socket) => {
      socket.on('close', () => {
        resolve();
      });
    });
  });
  const waiting = registered['flux_ask']?.execute('t', { question: 'x' }, controller.signal);
  controller.abort();
  await expect(waiting).rejects.toThrow('aborted by the operator');
  await closed;
});

// flux_pr and flux_pr_wait (ADR 0045) send the same `pr.status` and `pr.wait` lines as
// flux-mcp.ts and read the daemon's answer back as the same text (pr-tools-text.ts).
test('the PR tools forward to the daemon and read its answer back as text', async () => {
  // The status finds the PR not read yet; the wait runs out of time.
  const outcomes = ['pending', 'timeout'];
  process.env['FLUX_CONTROL_SOCKET'] = await listen(() => {
    const result = { repo: 'o/r', number: 7, outcome: outcomes.shift(), sighting: null };
    return `${JSON.stringify({ ok: true, result })}\n`;
  });
  process.env['FLUX_SESSION'] = 's1';
  const registered = tools();
  const status = await registered['flux_pr']?.execute('t1', {
    pr: 'https://github.com/o/r/pull/7',
  });
  expect(status?.content[0]?.text).toContain('has not read o/r#7 from GitHub yet');
  const wait = await registered['flux_pr_wait']?.execute('t2', {
    pr: 'o/r#7',
    until: 'checks',
    sha: 'abc1234',
    timeoutMinutes: 25,
  });
  expect(wait?.content[0]?.text).toContain('the time ran out before every check');
  await expect(
    registered['flux_pr_wait']?.execute('t3', { pr: 'o/r#7', until: 'soon' }),
  ).rejects.toThrow('until must be one of');
  await expect(registered['flux_pr']?.execute('t4', { pr: 'seven' })).rejects.toThrow(
    'pr must be a pull request URL',
  );
  expect(seen).toEqual([
    { type: 'pr.status', session: 's1', repo: 'o/r', number: 7 },
    {
      type: 'pr.wait',
      session: 's1',
      repo: 'o/r',
      number: 7,
      until: 'checks',
      sha: 'abc1234',
      timeoutMs: 1_500_000,
    },
  ]);
});

// A wait holds the socket open until the PR moves; aborting the turn must let go of it, which the
// daemon reads as the waiter gone (attach-control.ts).
test('aborting the signal while flux_pr_wait waits hangs up on the daemon and fails the call', async () => {
  process.env['FLUX_CONTROL_SOCKET'] = await listen(() => '');
  const controller = new AbortController();
  const closed = new Promise<void>((resolve) => {
    server?.on('connection', (socket) => {
      socket.on('close', () => {
        resolve();
      });
    });
  });
  const waiting = tools()['flux_pr_wait']?.execute(
    't',
    { pr: 'o/r#7', until: 'merged' },
    controller.signal,
  );
  controller.abort();
  await expect(waiting).rejects.toThrow('aborted by the operator');
  await closed;
});

// pi may pass a signal that is already aborted: the call fails at once, without asking the daemon.
test('a flux_pr_wait whose signal is already aborted fails without connecting', async () => {
  process.env['FLUX_CONTROL_SOCKET'] = await listen(() => '');
  const controller = new AbortController();
  controller.abort();
  await expect(
    tools()['flux_pr_wait']?.execute('t', { pr: 'o/r#7', until: 'merged' }, controller.signal),
  ).rejects.toThrow('aborted by the operator');
  expect(seen).toEqual([]);
});
