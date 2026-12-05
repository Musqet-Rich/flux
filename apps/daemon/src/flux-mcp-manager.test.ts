import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { ControlRequest, ControlSocket } from './create-control-socket.ts';
import { createControlSocket } from './create-control-socket.ts';

// The real flux-mcp binary started with --manager as a child process, speaking JSON-RPC over stdio against a real
// control socket whose handler the test controls (mirrors flux-mcp.test.ts). Every forwarded
// control request must pass the socket's own guard, so this also proves the tools build valid
// requests.

const binary = fileURLToPath(new URL('./flux-mcp.ts', import.meta.url));
let socketPath: string;
let control: ControlSocket;
let requests: ControlRequest[];

// A broadcast's per-target outcomes as the daemon returns them (manager-broadcast.ts).
const broadcastReply = {
  results: [
    { target: 's2', outcome: 'sent', seq: 7 },
    { target: 's4', outcome: 'held', seq: 8, contextTokens: 312_400 },
    { target: 's5', outcome: 'refused', reason: 'session s5 is archived' },
    { target: 's6', outcome: 'held', queued: true },
  ],
  sent: 1,
  held: 2,
  refused: 1,
};

// The list as the daemon returns it, three rows and the count the default scope hid.
const listReply = {
  sessions: [
    {
      session: 's2',
      title: 'Worker',
      harness: 'claude',
      state: 'waiting_user',
      repo: '/r',
      branch: 'b',
      asks: [
        { askId: 'a1', question: 'Deploy now?\nIt is late.' },
        { askId: 'a2', question: 'Which region?', options: ['eu', 'us'] },
      ],
    },
    // A row with no asks, as an older daemon's list would carry it.
    { session: 's3', title: 'Idle', harness: 'pi', state: 'idle', repo: '/r', branch: 'c' },
    {
      session: 's4',
      title: 'Big',
      harness: 'claude',
      state: 'running',
      repo: '/r',
      branch: 'd',
      contextTokens: 312_400,
      contextLevel: 'red',
    },
  ],
  hidden: 3,
};

const eventsReply = { text: 'Events (…): 0', count: 0 };

beforeEach(async () => {
  socketPath = join(await mkdtemp(join(tmpdir(), 'flux-mgr-mcp-')), 'control.sock');
  requests = [];
  control = createControlSocket({
    path: socketPath,
    handle: (request) => {
      requests.push(request);
      if (request.type === 'sessions.list') return Promise.resolve(listReply);
      if (request.type === 'session.open')
        return Promise.resolve({ session: 'new1', title: 'Sub', repo: '/code/app' });
      // A `/compact` to a busy session is queued (ADR 0056).
      if (request.type === 'session.send' && request.target === 's6') {
        return Promise.resolve({ queued: 'compact' });
      }
      // A send to the big session is held while it compacts (ADR 0042 § 20).
      if (request.type === 'session.send' && request.target === 's4') {
        return Promise.resolve({ seq: 8, deferred: 'context', contextTokens: 312_400 });
      }
      if (request.type === 'session.send') return Promise.resolve({ seq: 7 });
      // The daemon stores the title trimmed and says back what it stored.
      if (request.type === 'session.rename') {
        return Promise.resolve({ renamed: request.target, title: request.title.trim() });
      }
      if (request.type === 'session.read') return Promise.resolve({ digest: 'user: hi', count: 1 });
      if (request.type === 'session.wait') {
        return Promise.resolve({ outcome: 'met', text: 'met: s2 is idle with nothing pending' });
      }
      return Promise.resolve(request.type === 'session.broadcast' ? broadcastReply : eventsReply);
    },
  });
  await control.listen();
});

afterEach(async () => {
  await control.close();
});

interface Server {
  call: (method: string, params?: unknown, id?: number) => Promise<Record<string, unknown>>;
  close: () => void;
}

const start = (): Server => {
  const child = spawn(process.execPath, [binary, '--manager'], {
    env: { ...process.env, FLUX_CONTROL_SOCKET: socketPath, FLUX_SESSION: 'm1' },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const waiters = new Map<number, (reply: Record<string, unknown>) => void>();
  createInterface({ input: child.stdout }).on('line', (line) => {
    const reply: Record<string, unknown> = JSON.parse(line);
    waiters.get(Number(reply['id']))?.(reply);
  });
  let nextId = 1;
  return {
    call: (method, params = {}, id = nextId++) =>
      new Promise((resolve) => {
        waiters.set(id, resolve);
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      }),
    close: () => {
      child.stdin.end();
      child.kill();
    },
  };
};

const text = (reply: Record<string, unknown>): string => {
  const result = reply['result'] as { content: { text: string }[] };
  return result.content[0]?.text ?? '';
};

test('advertises the ten manager tools and forwards list and open', async () => {
  const server = start();
  const init = await server.call('initialize', { protocolVersion: '2024-11-05' });
  expect(init['result']).toMatchObject({ serverInfo: { name: 'flux-manager' } });
  const list = await server.call('tools/list');
  const tools = (list['result'] as { tools: { name: string }[] }).tools.map((t) => t.name);
  expect(tools).toEqual([
    'flux_sessions_list',
    'flux_session_open',
    'flux_session_send',
    'flux_session_close',
    'flux_session_rename',
    'flux_session_read',
    'flux_session_wait',
    'flux_session_answer',
    'flux_events_read',
    'flux_session_broadcast',
  ]);
  const listed = await server.call('tools/call', { name: 'flux_sessions_list', arguments: {} });
  // ADR 0042 § 20: the size and level ride on the line when the box has them; ADR 0046 § 4: the
  // count the default scope hid closes the list.
  expect(text(listed)).toBe(
    's2  waiting_user  claude  b  Worker\n    waiting on ask a1: Deploy now? It is late.\n    waiting on ask a2: Which region? [options: eu | us]\ns3  idle  pi  c  Idle\ns4  running  claude  d  Big  ctx 312k red\n(3 not under you hidden. Pass all: true to list them.)',
  );
  const opened = await server.call('tools/call', {
    name: 'flux_session_open',
    arguments: { repo: '/r', branch: 'feat', harness: 'claude', title: 'Sub' },
  });
  // The path the repo name resolved to is said back, so the manager sees which it got.
  expect(text(opened)).toBe('Opened session new1 (Sub) in /code/app');
  // opencode is a first-class harness (ADR 0027): the choice is forwarded, not downgraded.
  const openedOc = await server.call('tools/call', {
    name: 'flux_session_open',
    arguments: { repo: '/r', branch: 'oc', harness: 'opencode' },
  });
  expect(text(openedOc)).toBe('Opened session new1 (Sub) in /code/app');
  expect(requests).toEqual([
    { type: 'sessions.list', session: 'm1' },
    {
      type: 'session.open',
      session: 'm1',
      repo: '/r',
      branch: 'feat',
      harness: 'claude',
      title: 'Sub',
    },
    { type: 'session.open', session: 'm1', repo: '/r', branch: 'oc', harness: 'opencode' },
  ]);
  server.close();
});

test('a send held while its target compacts says so, and that it need not be resent', async () => {
  const server = start();
  const held = await server.call('tools/call', {
    name: 'flux_session_send',
    arguments: { target: 's4', text: 'go' },
  });
  expect(text(held)).toBe(
    'Held for s4 (seq 8): the session is saving its notes and compacting first (its context is 312k tokens). Your message is delivered when that is done; you need not resend it.',
  );
  server.close();
});

test('a /compact queued for a busy session says so, and that it need not be resent', async () => {
  const server = start();
  const queued = await server.call('tools/call', {
    name: 'flux_session_send',
    arguments: { target: 's6', text: '/compact' },
  });
  expect(text(queued)).toBe(
    'Queued for s6: it is busy, so the /compact runs once it is idle with nothing waiting. A later /compact replaces it; you need not resend it.',
  );
  server.close();
});

test('forwards send, close, read and answer to the control socket with readable results', async () => {
  const server = start();
  const sent = await server.call('tools/call', {
    name: 'flux_session_send',
    arguments: { target: 's2', text: 'go' },
  });
  expect(text(sent)).toBe('Sent to s2 (seq 7)');
  const closed = await server.call('tools/call', {
    name: 'flux_session_close',
    arguments: { target: 's2' },
  });
  expect(text(closed)).toContain('Archived s2');
  const read = await server.call('tools/call', {
    name: 'flux_session_read',
    arguments: { target: 's2', limit: 5 },
  });
  expect(text(read)).toBe('user: hi');
  const answered = await server.call('tools/call', {
    name: 'flux_session_answer',
    arguments: { target: 's2', askId: 'a1', answer: 'yes' },
  });
  expect(text(answered)).toBe('Answered ask a1 on s2');
  const malformed = await server.call('tools/call', {
    name: 'flux_session_answer',
    arguments: { target: 's2', askId: 'a1' },
  });
  expect(malformed['result']).toMatchObject({ isError: true });
  expect(requests).toEqual([
    { type: 'session.send', session: 'm1', target: 's2', text: 'go' },
    { type: 'session.close', session: 'm1', target: 's2' },
    { type: 'session.read', session: 'm1', target: 's2', limit: 5 },
    { type: 'session.answer', session: 'm1', target: 's2', askId: 'a1', answer: 'yes' },
  ]);
  server.close();
});

// The manager is told the title as stored; an empty one is refused before any request.
test('flux_session_rename forwards the title and says back the trimmed one', async () => {
  const server = start();
  const renamed = await server.call('tools/call', {
    name: 'flux_session_rename',
    arguments: { target: 's2', title: '  Fix login ' },
  });
  expect(text(renamed)).toBe('Renamed s2 to "Fix login"');
  const empty = await server.call('tools/call', {
    name: 'flux_session_rename',
    arguments: { target: 's2', title: '' },
  });
  expect(empty['result']).toMatchObject({ isError: true });
  expect(text(empty)).toBe('title is empty');
  expect(requests).toEqual([
    { type: 'session.rename', session: 'm1', target: 's2', title: '  Fix login ' },
  ]);
  server.close();
});

// An empty or blank answer is refused by the tool with a clear message, never sent.
test('flux_session_answer refuses an empty or blank answer before any request', async () => {
  const server = start();
  const refusal = {
    content: [
      {
        type: 'text',
        text: 'answer must not be empty: give the session a reply (one of its options, if it offered some)',
      },
    ],
    isError: true,
  };
  const empty = await server.call('tools/call', {
    name: 'flux_session_answer',
    arguments: { target: 's2', askId: 'a1', answer: '' },
  });
  expect(empty['result']).toEqual(refusal);
  const blank = await server.call('tools/call', {
    name: 'flux_session_answer',
    arguments: { target: 's2', askId: 'a1', answer: '   ' },
  });
  expect(blank['result']).toEqual(refusal);
  expect(requests).toEqual([]);
  server.close();
});

test('a daemon-side rejection is surfaced as an error result, not a crash', async () => {
  const server = start();
  const bad = await server.call('tools/call', { name: 'nope', arguments: {} });
  expect(bad['result']).toMatchObject({ isError: true });
  const stillAlive = await server.call('ping');
  expect(stillAlive['result']).toEqual({});
  server.close();
});

test('flux_events_read forwards only the given filters, lowers a limit past the cap', async () => {
  const server = start();
  const all = await server.call('tools/call', { name: 'flux_events_read', arguments: {} });
  expect(text(all)).toBe('Events (…): 0');
  await server.call('tools/call', {
    name: 'flux_events_read',
    arguments: {
      session: 's2',
      kinds: ['notify', 'reply'],
      level: 'blocked',
      since: '2026-12-04T09:00:00Z',
      limit: 500,
    },
  });
  expect(requests).toEqual([
    { type: 'events.read', session: 'm1' },
    {
      type: 'events.read',
      session: 'm1',
      target: 's2',
      kinds: ['notify', 'reply'],
      level: 'blocked',
      since: '2026-12-04T09:00:00Z',
      limit: 200,
    },
  ]);
  server.close();
});

// A bad argument gets a message saying what is wanted, and nothing reaches the daemon.
test('flux_sessions_list forwards only the given filters, one state as a list (ADR 0046 § 4)', async () => {
  const server = start();
  const calls = [
    { repo: 'flux', state: 'idle', children: true },
    { state: ['running', 'waiting_user'], all: true, children: false },
  ];
  await Promise.all(
    calls.map((args) => server.call('tools/call', { name: 'flux_sessions_list', arguments: args })),
  );
  expect(requests.toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))).toEqual([
    { type: 'sessions.list', session: 'm1', repo: 'flux', state: ['idle'], children: true },
    { type: 'sessions.list', session: 'm1', state: ['running', 'waiting_user'], all: true },
  ]);
  const bad = [
    { state: 'asleep' },
    { state: [] },
    { repo: '' },
    { all: 'yes' },
    { children: true, all: true },
  ];
  const replies = await Promise.all(
    bad.map((args) => server.call('tools/call', { name: 'flux_sessions_list', arguments: args })),
  );
  for (const reply of replies) {
    expect(reply['result']).toMatchObject({ isError: true });
    expect(text(reply)).toMatch(/^flux_sessions_list wants: /u);
  }
  expect(requests).toHaveLength(2);
  server.close();
});

test('flux_events_read refuses bad arguments before any request', async () => {
  const server = start();
  const bad = [{ kinds: ['tool'] }, { kinds: [] }, { level: 'urgent' }, { since: 'yesterday' }];
  const replies = await Promise.all(
    [...bad, { limit: 0 }, { session: '' }].map((args) =>
      server.call('tools/call', { name: 'flux_events_read', arguments: args }),
    ),
  );
  for (const reply of replies) {
    expect(reply['result']).toMatchObject({ isError: true });
    expect(text(reply)).toMatch(/^flux_events_read wants: /u);
  }
  expect(requests).toEqual([]);
  server.close();
});

test('flux_session_broadcast forwards targets or children and renders a line per target', async () => {
  const server = start();
  const listed = await server.call('tools/call', {
    name: 'flux_session_broadcast',
    arguments: { text: 'go', targets: ['s2', 's4', 's5'] },
  });
  expect(text(listed)).toBe(
    [
      's2: sent (seq 7)',
      's4: held (seq 8): saving its notes and compacting first, its context is 312k tokens; delivered when that is done, no need to resend',
      's5: refused: session s5 is archived',
      's6: queued: busy, its /compact runs once it is idle',
      'Broadcast to 4 sessions: 1 sent, 2 held, 1 refused.',
    ].join('\n'),
  );
  await server.call('tools/call', {
    name: 'flux_session_broadcast',
    arguments: { text: 'go', children: true },
  });
  await server.call('tools/call', {
    name: 'flux_session_broadcast',
    arguments: { text: 'go', targets: ['s2'], children: false },
  });
  expect(requests).toEqual([
    { type: 'session.broadcast', session: 'm1', text: 'go', targets: ['s2', 's4', 's5'] },
    { type: 'session.broadcast', session: 'm1', text: 'go', children: true },
    { type: 'session.broadcast', session: 'm1', text: 'go', targets: ['s2'] },
  ]);
  server.close();
});

test('flux_session_broadcast refuses a malformed call before any request', async () => {
  const server = start();
  const cases = [
    [{ text: 'go' }, 'give exactly one of targets (a list of session ids) or children: true'],
    [
      { text: 'go', targets: ['s2'], children: true },
      'give exactly one of targets (a list of session ids) or children: true',
    ],
    [
      { text: 'go', children: false },
      'give exactly one of targets (a list of session ids) or children: true',
    ],
    [{ text: '', targets: ['s2'] }, 'text is required'],
    [{ text: 'go', targets: ['s2', ''] }, 'targets must be a list of session ids'],
    [{ text: 'go', targets: 's2' }, 'targets must be a list of session ids'],
  ] as const;
  const replies = await Promise.all(
    cases.map(([args]) =>
      server.call('tools/call', { name: 'flux_session_broadcast', arguments: args }),
    ),
  );
  expect(replies.map((r) => r['result'])).toEqual(
    cases.map(([, message]) => ({ content: [{ type: 'text', text: message }], isError: true })),
  );
  expect(requests).toEqual([]);
  server.close();
});

test('forwards a wait in milliseconds and refuses bad arguments before asking the daemon', async () => {
  const server = start();
  const wait = async (args: Record<string, unknown>): Promise<string> =>
    text(await server.call('tools/call', { name: 'flux_session_wait', arguments: args }));
  expect(await wait({ target: 's2', until: 'idle' })).toBe('met: s2 is idle with nothing pending');
  await wait({ target: 's2', until: 'done', timeoutMinutes: 2.5 });
  const bad =
    'flux_session_wait wants: target a session id; until idle, question, done or blocked; timeoutMinutes a number from 1 to 60';
  expect(await wait({ target: 's2', until: 'later' })).toBe(bad);
  expect(await wait({ target: 's2', until: 'idle', timeoutMinutes: 61 })).toBe(bad);
  expect(await wait({ until: 'idle' })).toBe(bad);
  expect(requests).toEqual([
    { type: 'session.wait', session: 'm1', target: 's2', until: 'idle' },
    { type: 'session.wait', session: 'm1', target: 's2', until: 'done', timeoutMs: 150_000 },
  ]);
  server.close();
});
