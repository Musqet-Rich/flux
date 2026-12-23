import type { Wire } from '@flux/protocol';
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

// The account at the wire: the daemon's reader is asked at the spawn and again with the agent's
// `rate_limit` reading; a `/login` in between (the reader's answer changing) sends
// `session.account` ahead of the event, so a device folds the reading under the new account, and
// the summary carries the account with its usage. A reading filed under no account is broadcast
// like any other, so the account is restated after it.

const fake = join(import.meta.dirname, '../test/fake-claude.ts');
const fixture = join(import.meta.dirname, '../test/fixtures/claude/session-two-turns.jsonl');
const alice = { kind: 'oauth', email: 'alice@example.com' };
const bob = { kind: 'oauth', email: 'bob@example.com', org: 'Example Org' };
let relay: FakeRelay;
let frames: FrameRouter;
let daemon: Daemon;

afterEach(async () => {
  await daemon.stop();
  await relay.close();
  delete process.env['FLUX_FAKE_FIXTURE'];
});

// Logged in as alice for the first `reads` looks (the spawn is one), as bob from then on.
const logins = (reads: number): (() => typeof alice) => {
  const queue = Array.from({ length: reads }, () => alice);
  return () => queue.shift() ?? bob;
};

const setup = async (reads: number) => {
  const { root, repos, repo } = await tempRepo();
  process.env['FLUX_FAKE_FIXTURE'] = fixture;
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
    claudeAccount: logins(reads),
  });
  await daemon.start();
  await relay.host();
  return { repo };
};

const { device, call, untilMatch, pair } = daemonDevice({
  daemon: () => daemon,
  relay: () => relay,
  frames: () => frames,
});

const isReading = (m: Wire): boolean => m.kind === 'event' && m.event.type === 'rate_limit';

const bobOrReading = (m: Wire): boolean =>
  (m.kind === 'ephemeral' &&
    m.data.type === 'session.account' &&
    m.data.account?.email === bob.email) ||
  isReading(m);

test('a /login seen at a reading reaches the device before the reading, and the list', async () => {
  const { repo } = await setup(1);
  const d = await device();
  await pair(d);
  const { session } = (await call(d, 'sessions.create', {
    repo,
    branch: 'flux/acct',
    harness: 'claude',
  })) as { session: string };
  await call(d, 'agent.send', { session, text: 'go' });
  const first = await untilMatch(d, bobOrReading);
  expect(first).toMatchObject({ kind: 'ephemeral', data: { session, account: bob } });
  expect(await untilMatch(d, bobOrReading)).toMatchObject({ event: { type: 'rate_limit' } });
  const listed = (await call(d, 'sessions.list', {})) as { session: string }[];
  expect(listed.find((s) => s.session === session)).toMatchObject({
    account: bob,
    usage: [{ name: 'five_hour' }, { name: 'seven_day' }, { name: 'seven_day_overage_included' }],
  });
});

test('a reading that is the old account’s is followed by the new account restated', async () => {
  const { repo } = await setup(3);
  const d = await device();
  await pair(d);
  const start = async (branch: string): Promise<string> => {
    const made = await call(d, 'sessions.create', { repo, branch, harness: 'claude' });
    const { session } = made as { session: string };
    await call(d, 'agent.send', { session, text: 'go' });
    return session;
  };
  await start('flux/old');
  expect(await untilMatch(d, bobOrReading)).toMatchObject({ event: { type: 'rate_limit' } });
  // The same fixture, so the same weekly reset, with bob logged in once this agent has started.
  const session = await start('flux/new');
  expect(await untilMatch(d, isReading)).toMatchObject({ event: { session } });
  const restated = await untilMatch(d, bobOrReading);
  expect(restated).toEqual({
    kind: 'ephemeral',
    data: { type: 'session.account', session, account: bob },
  });
});
