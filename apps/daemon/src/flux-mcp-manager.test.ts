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
    { target: 's7', outcome: 'sent', seq: 9, fresh: true, revived: true, dropped: ['m2'] },
  ],
  sent: 2,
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
      state: 'idle',
      repo: '/r',
      branch: 'b',
    },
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
      // A Builder reused (ADR 0063 § 13): revived from the archive, cleared first, or both; the
      // clear drops what other senders had queued for it.
      if (request.type === 'session.send' && request.target === 's7') {
        return Promise.resolve({
          seq: 9,
          revived: true,
          ...(request.fresh ? { fresh: true, dropped: ['m2', 'm2', 'wake'] } : {}),
        });
      }
      if (request.type === 'session.send') return Promise.resolve({ seq: 7 });
      // The daemon stores the title trimmed and says back what it stored.
      if (request.type === 'session.update') {
        return Promise.resolve({
          session: request.target,
          ...(request.title === undefined ? {} : { title: request.title.trim() }),
          ...(request.archive === true ? { archived: true } : {}),
        });
      }
      if (request.type === 'session.read') return Promise.resolve({ digest: 'user: hi', count: 1 });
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

test('advertises the four manager tools and forwards list and open', async () => {
  const server = start();
  const init = await server.call('initialize', { protocolVersion: '2024-11-05' });
  expect(init['result']).toMatchObject({ serverInfo: { name: 'flux-manager' } });
  const list = await server.call('tools/list');
  const tools = (list['result'] as { tools: { name: string; description: string }[] }).tools;
  const live = tools.filter((t) => !t.description.startsWith('Removed in 2.0: '));
  expect(live.map((t) => t.name)).toEqual(['flux_read', 'flux_open', 'flux_send', 'flux_update']);
  const listed = await server.call('tools/call', { name: 'flux_read', arguments: {} });
  // ADR 0042 § 20: the size and level ride on the line when the box has them; ADR 0046 § 4: the
  // count the default scope hid closes the list.
  expect(text(listed)).toBe(
    's2  idle  claude  b  Worker\ns3  idle  pi  c  Idle\ns4  running  claude  d  Big  ctx 312k red\n(3 not under you hidden.)',
  );
  const opened = await server.call('tools/call', {
    name: 'flux_open',
    arguments: { repo: '/r', branch: 'feat', harness: 'claude', title: 'Sub' },
  });
  // The path the repo name resolved to is said back, so the manager sees which it got.
  expect(text(opened)).toBe('Opened session new1 (Sub) in /code/app');
  // opencode is a first-class harness (ADR 0027): the choice is forwarded, not downgraded.
  const openedOc = await server.call('tools/call', {
    name: 'flux_open',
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
    name: 'flux_send',
    arguments: { to: 's4', text: 'go' },
  });
  expect(text(held)).toBe(
    'Held for s4 (seq 8): the session is saving its notes and compacting first (its context is 312k tokens). Your message is delivered when that is done; you need not resend it.',
  );
  server.close();
});

test('a /compact queued for a busy session says so, and that it need not be resent', async () => {
  const server = start();
  const queued = await server.call('tools/call', {
    name: 'flux_send',
    arguments: { to: 's6', text: '/compact' },
  });
  expect(text(queued)).toBe(
    'Queued for s6: it is busy, so the /compact runs once it is idle with nothing waiting. A later /compact replaces it; you need not resend it.',
  );
  server.close();
});

test('forwards send, update and read to the control socket with readable results', async () => {
  const server = start();
  const sent = await server.call('tools/call', {
    name: 'flux_send',
    arguments: { to: 's2', text: 'go' },
  });
  expect(text(sent)).toBe('Sent to s2 (seq 7)');
  const closed = await server.call('tools/call', {
    name: 'flux_update',
    arguments: { target: 's2', archive: true },
  });
  expect(text(closed)).toBe('Archived s2 (reversible; the operator can reopen it)');
  const read = await server.call('tools/call', {
    name: 'flux_read',
    arguments: { target: 's2' },
  });
  expect(text(read)).toBe('user: hi');
  expect(requests).toEqual([
    { type: 'session.send', session: 'm1', target: 's2', text: 'go' },
    { type: 'session.update', session: 'm1', target: 's2', archive: true },
    { type: 'session.read', session: 'm1', target: 's2' },
  ]);
  server.close();
});

// The manager is told the title as stored; an empty title, or neither part, is refused before
// any request, and a rename and an archive go together in one request.
test('flux_update renames, archives or both, and says back the trimmed title', async () => {
  const server = start();
  const call = (args: Record<string, unknown>): Promise<Record<string, unknown>> =>
    server.call('tools/call', { name: 'flux_update', arguments: args });
  expect(text(await call({ target: 's2', title: '  Fix login ' }))).toBe(
    'Renamed s2 to "Fix login"',
  );
  expect(text(await call({ target: 's3', title: 'Done', archive: true }))).toBe(
    'Renamed s3 to "Done" and archived (reversible; the operator can reopen it)',
  );
  const empty = await call({ target: 's2', title: '' });
  expect(empty['result']).toMatchObject({ isError: true });
  expect(text(empty)).toBe('title is empty');
  const neither = await call({ target: 's2' });
  expect(neither['result']).toMatchObject({ isError: true });
  expect(text(neither)).toBe('give a title, archive: true, or both');
  // `archive: false` is no archive, so with no title it is the same refusal.
  expect(text(await call({ target: 's2', archive: false }))).toBe(
    'give a title, archive: true, or both',
  );
  // A null is an omitted field; an archive that is not a boolean is refused, not ignored.
  expect(text(await call({ target: 's2', title: null, archive: true }))).toBe(
    'Archived s2 (reversible; the operator can reopen it)',
  );
  expect(text(await call({ target: 's2', title: 'x', archive: 'true' }))).toBe(
    'archive must be true or false',
  );
  expect(text(await call({ target: 's2', title: 3 }))).toBe('title must be a string');
  expect(requests).toEqual([
    { type: 'session.update', session: 'm1', target: 's2', title: '  Fix login ' },
    { type: 'session.update', session: 'm1', target: 's3', title: 'Done', archive: true },
    { type: 'session.update', session: 'm1', target: 's2', archive: true },
  ]);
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

test('flux_read with full reads the events, of the target or of the whole reach', async () => {
  const server = start();
  const all = await server.call('tools/call', { name: 'flux_read', arguments: { full: true } });
  expect(text(all)).toBe('Events (…): 0');
  // A model sends null for an optional it leaves out, and false for full means the digest.
  await server.call('tools/call', { name: 'flux_read', arguments: { target: 's2', full: true } });
  await server.call('tools/call', { name: 'flux_read', arguments: { target: null, full: false } });
  expect(requests).toEqual([
    { type: 'events.read', session: 'm1' },
    { type: 'events.read', session: 'm1', target: 's2' },
    { type: 'sessions.list', session: 'm1' },
  ]);
  server.close();
});

// A bad argument gets a message saying what is wanted, and nothing reaches the daemon.
test('flux_read refuses bad arguments before any request', async () => {
  const server = start();
  const bad = [{ target: '' }, { target: 3 }, { full: 'yes' }];
  const replies = await Promise.all(
    bad.map((args) => server.call('tools/call', { name: 'flux_read', arguments: args })),
  );
  for (const reply of replies) {
    expect(reply['result']).toMatchObject({ isError: true });
    expect(text(reply)).toMatch(/^flux_read wants: /u);
  }
  expect(requests).toEqual([]);
  server.close();
});

test('flux_send with fresh forwards it only when true, and says how the target was reused', async () => {
  const server = start();
  const call = (args: object) => server.call('tools/call', { name: 'flux_send', arguments: args });
  expect(text(await call({ to: 's7', text: 'go', fresh: true }))).toBe(
    'Sent to s7 (seq 9), revived from the archive and cleared first, dropping 3 queued messages it had not read yet (from m2, wake)',
  );
  expect(text(await call({ to: 's7', text: 'go' }))).toBe(
    'Sent to s7 (seq 9), revived from the archive',
  );
  expect(text(await call({ to: 's2', text: 'go', fresh: false }))).toBe('Sent to s2 (seq 7)');
  await call({ to: 'children', text: 'go', fresh: true });
  expect(requests).toEqual([
    { type: 'session.send', session: 'm1', target: 's7', text: 'go', fresh: true },
    { type: 'session.send', session: 'm1', target: 's7', text: 'go' },
    { type: 'session.send', session: 'm1', target: 's2', text: 'go' },
    { type: 'session.broadcast', session: 'm1', text: 'go', children: true, fresh: true },
  ]);
  server.close();
});

test('flux_send to a list or children forwards a broadcast and renders a line per target', async () => {
  const server = start();
  const listed = await server.call('tools/call', {
    name: 'flux_send',
    arguments: { to: ['s2', 's4', 's5'], text: 'go' },
  });
  expect(text(listed)).toBe(
    [
      's2: sent (seq 7)',
      's4: held (seq 8): saving its notes and compacting first, its context is 312k tokens; delivered when that is done, no need to resend',
      's5: refused: session s5 is archived',
      's6: queued: busy, its /compact runs once it is idle',
      's7: sent (seq 9), revived from the archive and cleared first, dropping 1 queued message it had not read yet (from m2)',
      'Sent to 5 sessions, labelled as a broadcast: 2 sent, 2 held, 1 refused.',
    ].join('\n'),
  );
  await server.call('tools/call', {
    name: 'flux_send',
    arguments: { to: 'children', text: 'go' },
  });
  await server.call('tools/call', {
    name: 'flux_send',
    arguments: { to: ['s2'], text: 'go' },
  });
  expect(requests).toEqual([
    { type: 'session.broadcast', session: 'm1', text: 'go', targets: ['s2', 's4', 's5'] },
    { type: 'session.broadcast', session: 'm1', text: 'go', children: true },
    { type: 'session.broadcast', session: 'm1', text: 'go', targets: ['s2'] },
  ]);
  server.close();
});

test('flux_send refuses a malformed call before any request, and the old tools are gone', async () => {
  const server = start();
  const to = 'to must be a session id, a list of session ids, or "children"';
  const cases = [
    [{ text: 'go' }, to],
    [{ to: '', text: 'go' }, to],
    [{ to: [], text: 'go' }, to],
    [{ to: ['s2', ''], text: 'go' }, to],
    [{ to: 3, text: 'go' }, to],
    [{ to: 's2', text: '' }, 'text is required'],
    [{ to: 's2' }, 'text is required'],
    [{ to: 's2', text: 'go', fresh: 'yes' }, 'fresh must be true or false'],
  ] as const;
  const replies = await Promise.all(
    cases.map(([args]) => server.call('tools/call', { name: 'flux_send', arguments: args })),
  );
  expect(replies.map((r) => r['result'])).toEqual(
    cases.map(([, message]) => ({ content: [{ type: 'text', text: message }], isError: true })),
  );
  const old = await Promise.all(
    ['flux_session_send', 'flux_session_broadcast'].map((name) =>
      server.call('tools/call', { name, arguments: { target: 's2', text: 'go' } }),
    ),
  );
  for (const reply of old) expect(reply['result']).toMatchObject({ isError: true });
  expect(requests).toEqual([]);
  server.close();
});

// The manager tools 2.0 folded away are stubs (ADR 0063 § 12.2, Resolved question 4): listed as
// removed, and a call is only the error naming what replaced it, with no control request.
test.each([
  ['flux_sessions_list', 'call flux_read with no target'],
  ['flux_session_read', 'call flux_read with the target'],
  ['flux_events_read', 'call flux_read with full: true'],
  ['flux_session_open', 'call flux_open'],
  ['flux_session_send', 'call flux_send'],
  ['flux_session_broadcast', 'call flux_send with a list of ids or "children"'],
  ['flux_session_answer', 'answer with flux_send'],
  ['flux_session_close', 'call flux_update with archive: true'],
  ['flux_session_rename', 'call flux_update with a title'],
  [
    'flux_session_wait',
    'end your turn: in a chain a report from the session wakes you, otherwise read it later with flux_read',
  ],
])('%s is a stub naming its replacement', async (name, replacement) => {
  const server = start();
  const list = await server.call('tools/list');
  const tools = (list['result'] as { tools: { name: string; description: string }[] }).tools;
  expect(tools.find((t) => t.name === name)?.description).toBe(`Removed in 2.0: ${replacement}.`);
  const called = await server.call('tools/call', { name, arguments: { target: 's2' } });
  expect(called['result']).toEqual({
    content: [{ type: 'text', text: `${name} was removed in Flux 2.0: ${replacement}.` }],
    isError: true,
  });
  expect(requests).toEqual([]);
  server.close();
});
