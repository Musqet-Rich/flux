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

// A report-tool switch inherited from the shell running the tests must not change the tools.
beforeEach(() => {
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
  const live = Object.values(registered).filter((t) => t.label !== 'Removed in 2.0');
  expect(live.map((t) => t.name)).toEqual(['flux_choices', 'flux_push', 'flux_pr']);
  // flux_pr carries flux-mcp.ts's name, description and schema (pr-tools.ts), plus pi's own.
  const [status] = prTools.definitions;
  expect(registered['flux_pr']).toMatchObject({
    description: status?.description,
    parameters: status?.inputSchema,
  });
  expect(registered['flux_pr']?.promptGuidelines[0]).toContain('flux_pr');
  expect(registered['flux_pr']?.promptGuidelines[2]).toContain('end your turn');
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

// One turn's signal is handed to every call in it: a call that settles stops listening on it, so
// many calls in one turn leave nothing behind (Node warns past 10 listeners).
test('calls that settle leave no abort listener on the turn signal', async () => {
  process.env['FLUX_CONTROL_SOCKET'] = await listen(
    () => `${JSON.stringify({ ok: true, result: { pushed: true } })}\n`,
  );
  const push = tool('flux_push');
  const turn = new AbortController();
  await Array.from({ length: 12 }).reduce<Promise<void>>(async (before) => {
    await before;
    await push.execute('t', { text: 'again?' }, turn.signal);
  }, Promise.resolve());
  expect(seen).toHaveLength(12);
  expect(getEventListeners(turn.signal, 'abort')).toHaveLength(0);
});

test('bad arguments and daemon failures are thrown, which pi reports to the model as errors', async () => {
  process.env['FLUX_CONTROL_SOCKET'] = await listen(
    () => `${JSON.stringify({ ok: false, error: 'no such session' })}\n`,
  );
  await expect(tool('flux_push').execute('t', {})).rejects.toThrow('text is required');
  await expect(tool('flux_push').execute('t', { text: 'x' })).rejects.toThrow('no such session');
  process.env['FLUX_CONTROL_SOCKET'] = await listen(() => 'not json\n');
  await expect(tool('flux_push').execute('t', { text: 'x' })).rejects.toThrow('unreadable reply');
  process.env['FLUX_CONTROL_SOCKET'] = await listen(() => ' ');
  await expect(tool('flux_push').execute('t', { text: 'x' })).rejects.toThrow(
    'closed without replying',
  );
  process.env['FLUX_CONTROL_SOCKET'] = join(tmpdir(), 'flux-no-such.sock');
  await expect(tool('flux_push').execute('t', { text: 'x' })).rejects.toThrow('unreachable');
});

// flux_pr (ADR 0063 § 7) sends the same `pr.status` line as flux-mcp.ts and reads the daemon's
// answer back as the same text (pr-tools-text.ts).
test('flux_pr forwards to the daemon and reads its answer back as text', async () => {
  // The status finds the PR not read yet.
  process.env['FLUX_CONTROL_SOCKET'] = await listen(() => {
    const result = { repo: 'o/r', number: 7, outcome: 'pending', sighting: null };
    return `${JSON.stringify({ ok: true, result })}\n`;
  });
  process.env['FLUX_SESSION'] = 's1';
  const registered = tools();
  const status = await registered['flux_pr']?.execute('t1', {
    pr: 'https://github.com/o/r/pull/7',
  });
  expect(status?.content[0]?.text).toContain('has not read o/r#7 from GitHub yet');
  await expect(registered['flux_pr']?.execute('t4', { pr: 'seven' })).rejects.toThrow(
    'pr must be a pull request URL',
  );
  expect(seen).toEqual([{ type: 'pr.status', session: 's1', repo: 'o/r', number: 7 }]);
});

// flux_pr on a PR not read yet holds the socket open for the first read; aborting the turn hangs
// up, which the daemon reads as the waiter gone (attach-control.ts).
test('aborting the signal while flux_pr waits hangs up on the daemon and fails the call', async () => {
  process.env['FLUX_CONTROL_SOCKET'] = await listen(() => '');
  const controller = new AbortController();
  const closed = new Promise<void>((resolve) => {
    server?.on('connection', (socket) => {
      socket.on('close', () => {
        resolve();
      });
    });
  });
  const waiting = tools()['flux_pr']?.execute('t', { pr: 'o/r#7' }, controller.signal);
  controller.abort();
  await expect(waiting).rejects.toThrow('aborted by the operator');
  await closed;
});

// pi may pass a signal that is already aborted: the call fails at once, without asking the daemon.
test('a flux_pr whose signal is already aborted fails without connecting', async () => {
  process.env['FLUX_CONTROL_SOCKET'] = await listen(() => '');
  const controller = new AbortController();
  controller.abort();
  await expect(
    tools()['flux_pr']?.execute('t', { pr: 'o/r#7' }, controller.signal),
  ).rejects.toThrow('aborted by the operator');
  expect(seen).toEqual([]);
});

// ADR 0063 § 12.2: pi refuses a name it was not given, so each removed floor tool is registered as
// a stub, described as removed, whose call is only the error naming its replacement by tier.
test('the removed floor tools are stubs that name their replacement and ask nothing', async () => {
  process.env['FLUX_CONTROL_SOCKET'] = await listen(() => '');
  const stubs = Object.values(tools()).filter((t) => t.label === 'Removed in 2.0');
  expect(stubs.map((t) => t.name)).toEqual([
    'flux_ask',
    'flux_notify',
    'flux_compact',
    'flux_help',
    'flux_file_send',
    'flux_pr_status',
    'flux_pr_wait',
  ]);
  for (const stub of stubs) expect(stub.description).toMatch(/^Removed in 2\.0: /u);
  await expect(tool('flux_pr_status').execute('t', { pr: 'o/r#7' })).rejects.toThrow(
    'flux_pr_status was removed in Flux 2.0: call flux_pr.',
  );
  await expect(tool('flux_notify').execute('t', {})).rejects.toThrow('call flux_push only if');
  process.env['FLUX_REPORT_TOOL'] = 'on';
  await expect(tool('flux_notify').execute('t', {})).rejects.toThrow(
    'flux_notify was removed in Flux 2.0: end your turn with flux_report.',
  );
  expect(seen).toEqual([]);
});
