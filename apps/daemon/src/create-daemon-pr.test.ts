import type { Wire } from '@flux/protocol';
import { bytes } from '@flux/protocol';
import { chmod, mkdir, writeFile } from 'node:fs/promises';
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

// `git.pr` from the phone, through the whole daemon against a fake relay and the fake agent (moved
// out of create-daemon.test.ts for its size), with the chain gate on as by default: a turn's own
// events send no tree frame, so none rides between the event and the result.

const fake = join(import.meta.dirname, '../test/fake-claude.ts');
const fixture = join(import.meta.dirname, '../test/fixtures/claude/session-two-turns.jsonl');
let relay: FakeRelay;
let frames: FrameRouter;
let daemon: Daemon;

afterEach(async () => {
  await daemon.stop();
  await relay.close();
});

const setup = async () => {
  process.env['FLUX_FAKE_FIXTURE'] = fixture;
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
  return { repo };
};

const { device, call, pair, collect } = daemonDevice({
  daemon: () => daemon,
  relay: () => relay,
  frames: () => frames,
});

const fakeGh = `#!/bin/sh
case "$2" in
  view) echo "no pull requests found for branch" >&2; exit 1 ;;
  create) echo "https://github.com/o/r/pull/8" ;;
esac
`;

// Opening a PR from the phone logs `pr.published`, the event the adapter logs when the agent
// opens one itself (ADR 0014, amended), and the caller sees that event before its result. `gh`
// is a script first on PATH, which the daemon reads when it is created (no PR yet, then one).
test('git.pr logs pr.published, seen by the caller before the result', async () => {
  const bin = join((await tempRepo()).root, 'bin');
  await mkdir(bin);
  await writeFile(join(bin, 'gh'), fakeGh);
  await chmod(join(bin, 'gh'), 0o755);
  const path = String(process.env['PATH']);
  process.env['PATH'] = `${bin}:${path}`;
  const { repo } = await setup();
  process.env['PATH'] = path;
  const d = await device();
  await pair(d);
  const created = await call(d, 'sessions.create', { repo, branch: 'flux/pr', harness: 'claude' });
  const { session } = created as { session: string };
  const rpc: Wire = { kind: 'rpc', id: 'p1', method: 'git.pr', params: { session, title: 'Ship' } };
  relay.send(await d.channel.seal(bytes.fromUtf8(JSON.stringify(rpc))));
  // The new subscription moves the tree rows (pr-watch-changes.ts), between the two.
  const [seen = []] = await collect([d], [4]);
  const url = 'https://github.com/o/r/pull/8';
  expect(seen.slice(1, 3).map((frame) => frame.kind)).toEqual(['ephemeral', 'ephemeral']);
  expect(seen.filter((frame) => frame.kind !== 'ephemeral')).toEqual([
    {
      kind: 'event',
      event: expect.objectContaining({
        type: 'pr.published',
        payload: { provider: 'github', url, repo: 'o/r', identifier: '8', action: 'created' },
      }),
    },
    { kind: 'rpc.result', id: 'p1', ok: true, result: { url } },
  ]);
  const synced = (await call(d, 'events.sync', { session, since: 0 })) as {
    events: { type: string }[];
  };
  expect(synced.events.map((e) => e.type)).toEqual(['session.created', 'pr.published']);
});
