import { connect } from 'node:net';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';

import { daemonDevice } from '../test/daemon-device.ts';
import type { FakeRelay } from '../test/fake-relay.ts';
import { startFakeRelay } from '../test/fake-relay.ts';
import type { FrameRouter } from '../test/frame-router.ts';
import { frameRouter } from '../test/frame-router.ts';
import { tempRepo } from '../test/temp-repo.ts';
import type { Daemon } from './create-daemon.ts';
import { createDaemon } from './create-daemon.ts';
import { createEventLog } from './create-event-log.ts';
import { openDatabase } from './open-database.ts';

// The daemon's lifecycle (ADR 0017) at the wire: what stop() does to an ask in flight, and what
// a start on the same data dir finds.

const fake = join(import.meta.dirname, '../test/fake-claude.ts');
const fixture = join(import.meta.dirname, '../test/fixtures/claude/session-two-turns.jsonl');
let relay: FakeRelay;
let frames: FrameRouter;
let daemon: Daemon;

afterEach(async () => {
  await daemon.stop();
  await relay.close();
  // Set by the one test that needs the fake to speak; the others rely on it staying silent.
  delete process.env['FLUX_FAKE_FIXTURE'];
});

const setup = async () => {
  const { root, repos, repo } = await tempRepo();
  relay = await startFakeRelay();
  frames = frameRouter(relay.nextFrame);
  daemon = await createDaemon({
    dataDir: join(root, 'data'),
    relayUrl: relay.url,
    reposDir: repos,
    daemonName: 'flux@test',
    pushSubject: 'mailto:ops@example.com',
    claudeCommand: fake,
    piCommand: 'no-such-binary-anywhere',
    opencodeCommand: 'no-such-binary-anywhere',
    claudeDir: join(root, 'claude'),
    home: root,
  });
  await daemon.start();
  await relay.host();
  return { repo, dataDir: join(root, 'data') };
};

const { device, call, untilEvent, pair } = daemonDevice({
  daemon: () => daemon,
  relay: () => relay,
  frames: () => frames,
});

// What flux-mcp does for flux_ask: one line to the control socket, then it waits for the reply.
const controlAsk = (session: string) => {
  const client = connect(daemon.controlSocket, () => {
    client.write(`${JSON.stringify({ type: 'ask', session, question: 'go on?' })}\n`);
  });
  const reply = new Promise<unknown>((resolve) => {
    client.once('data', (chunk: Buffer) => {
      resolve(JSON.parse(chunk.toString()));
    });
  });
  return { reply, end: () => client.end() };
};

test('stop answers an ask in flight as aborted on its connection and in the log', async () => {
  const { repo, dataDir } = await setup();
  const d = await device();
  await pair(d);
  await call(d, 'hello', { protocol: 1 });
  const created = (await call(d, 'sessions.create', { repo, branch: 'b', harness: 'claude' })) as {
    session: string;
  };
  const asked = controlAsk(created.session);
  await untilEvent(d, 'ask');
  await daemon.stop();
  expect(await asked.reply).toEqual({ ok: true, result: { answer: '', by: 'aborted' } });
  asked.end();
  const log = createEventLog({ db: openDatabase(join(dataDir, 'flux.sqlite')) });
  const tail = log.read(created.session, 0).events.slice(-4);
  expect(tail.map((e) => [e.type, e.payload])).toEqual([
    ['session.state', { state: 'waiting_user' }],
    ['session.state', { state: 'running' }],
    ['ask.answered', { askId: expect.any(String), answer: '', by: 'aborted' }],
    ['session.state', { state: 'idle', reason: 'agent closed' }],
  ]);
});

// sessions.clear mid-ask (ADR 0018): the ask is answered on its connection and in the log
// before the marker, once; the connection drop that follows adds nothing after it.
test('clear answers an ask in flight as aborted, logged before the marker', async () => {
  const { repo, dataDir } = await setup();
  const d = await device();
  await pair(d);
  await call(d, 'hello', { protocol: 1 });
  const created = (await call(d, 'sessions.create', { repo, branch: 'b', harness: 'claude' })) as {
    session: string;
  };
  const asked = controlAsk(created.session);
  await untilEvent(d, 'ask');
  await call(d, 'sessions.clear', { session: created.session });
  expect(await asked.reply).toEqual({ ok: true, result: { answer: '', by: 'aborted' } });
  asked.end();
  await daemon.stop();
  const log = createEventLog({ db: openDatabase(join(dataDir, 'flux.sqlite')) });
  const tail = log.read(created.session, 0).events.slice(-4);
  expect(tail.map((e) => [e.type, e.payload])).toEqual([
    ['session.state', { state: 'waiting_user' }],
    ['ask.answered', { askId: expect.any(String), answer: '', by: 'aborted' }],
    ['session.state', { state: 'idle', reason: 'agent closed' }],
    ['session.cleared', {}],
  ]);
});

// A bare `/clear` typed as a message is the same clear (ADR 0034): the agent closed, no
// `msg.user` for it, the marker's seq in the answer, the pending comment a device names on
// every send left pending, and refused when a reply or a file would have to ride along.
test('a bare /clear sent as a message is the clear, answered with the marker', async () => {
  // The fake replays a turn for `go`; the other tests here leave it silent.
  process.env['FLUX_FAKE_FIXTURE'] = fixture;
  const { repo, dataDir } = await setup();
  const d = await device();
  await pair(d);
  await call(d, 'hello', { protocol: 1 });
  const created = (await call(d, 'sessions.create', { repo, branch: 'b', harness: 'claude' })) as {
    session: string;
  };
  const { session } = created;
  await call(d, 'agent.send', { session, text: 'go' });
  await untilEvent(d, 'turn.ended');
  const ref = { path: 'README.md', rev: 'worktree', range: { startLine: 1, endLine: 1 } };
  const added = (await call(d, 'comments.add', { session, ref, text: 'why' })) as {
    commentId: string;
  };
  const commentIds = [added.commentId];
  const typed = (await call(d, 'agent.send', { session, text: ' /clear ', commentIds })) as {
    seq: number;
  };
  await expect(call(d, 'agent.send', { session, text: '/clear', replyTo: 1 })).rejects.toThrow(
    'bad_params: /clear takes no reply or attachments',
  );
  await daemon.stop();
  const log = createEventLog({ db: openDatabase(join(dataDir, 'flux.sqlite')) });
  const { events } = log.read(session, 0);
  // The marker is the last row, and what the send answered with (that the clear closed the
  // agent and forgot its id is session-lifecycle.test's).
  expect(events.at(-1)).toMatchObject({ seq: typed.seq, type: 'session.cleared', payload: {} });
  const sent = events.filter((e) => e.type === 'msg.user').map((e) => e.payload);
  expect(sent).toEqual([{ text: 'go', from: 'operator' }]);
  expect(events.map((e) => e.type)).not.toContain('comment.sent');
});

test('an archived session refuses a message, a clear included, until it is reopened', async () => {
  const { repo, dataDir } = await setup();
  const d = await device();
  await pair(d);
  const created = (await call(d, 'sessions.create', { repo, branch: 'b', harness: 'claude' })) as {
    session: string;
  };
  const { session } = created;
  await call(d, 'sessions.archive', { session });
  const refusal = `bad_params: session ${session} is archived`;
  await expect(call(d, 'agent.send', { session, text: 'still there?' })).rejects.toThrow(refusal);
  await expect(call(d, 'agent.send', { session, text: '/clear' })).rejects.toThrow(refusal);
  await call(d, 'sessions.unarchive', { session });
  const sent = (await call(d, 'agent.send', { session, text: 'back' })) as { seq: number };
  await daemon.stop();
  const { events } = createEventLog({ db: openDatabase(join(dataDir, 'flux.sqlite')) }).read(
    session,
    0,
  );
  const types = events.map((e) => e.type);
  expect(types).not.toContain('session.cleared');
  expect(events.filter((e) => e.type === 'msg.user').map((e) => e.payload)).toEqual([
    { text: 'back', from: 'operator' },
  ]);
  expect(events.find((e) => e.type === 'msg.user')?.seq).toBe(sent.seq);
});

// The session meter's flag over the wire: set, listed, cleared, and nothing logged for it.
test('sessions.setMeter turns the meter on and off, listed on the summary and never logged', async () => {
  const { repo } = await setup();
  const d = await device();
  await pair(d);
  const created = (await call(d, 'sessions.create', { repo, branch: 'b', harness: 'claude' })) as {
    session: string;
    lastSeq: number;
  };
  const { session } = created;
  await call(d, 'sessions.setMeter', { session, on: true });
  const listed = (await call(d, 'sessions.list', {})) as { meter?: boolean; lastSeq: number }[];
  expect(listed[0]).toMatchObject({ meter: true, lastSeq: created.lastSeq });
  await call(d, 'sessions.setMeter', { session, on: false });
  expect(((await call(d, 'sessions.list', {})) as object[])[0]).not.toHaveProperty('meter');
  await expect(call(d, 'sessions.setMeter', { session: 'nope', on: true })).rejects.toThrow(
    'not_found',
  );
});

// A shutdown that cannot wait for stop(): the lock goes at once, so the next daemon on this
// directory starts instead of refusing. (What it does to agents: create-session-supervisor.test.)
test('abandon releases the lock synchronously, so a new daemon can start', async () => {
  const { dataDir } = await setup();
  const config = {
    dataDir,
    relayUrl: relay.url,
    reposDir: dataDir,
    daemonName: 'flux@next',
    pushSubject: 'mailto:ops@example.com',
    claudeDir: dataDir,
    home: dataDir,
  };
  const refused = await createDaemon(config);
  await expect(refused.start()).rejects.toThrow('another flux daemon');
  daemon.abandon();
  const next = await createDaemon(config);
  await next.start();
  await next.stop();
  await daemon.stop();
});
