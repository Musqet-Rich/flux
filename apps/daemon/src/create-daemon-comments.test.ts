import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

import { daemonDevice } from '../test/daemon-device.ts';
import type { FakeRelay } from '../test/fake-relay.ts';
import { startFakeRelay } from '../test/fake-relay.ts';
import type { FrameRouter } from '../test/frame-router.ts';
import { frameRouter } from '../test/frame-router.ts';
import { tempRepo } from '../test/temp-repo.ts';
import type { Daemon } from './create-daemon.ts';
import { createDaemon } from './create-daemon.ts';

// Review comments from the device to the agent's own process, at each harness: the operator's
// words arrive with the code they are about, whichever way the harness takes its input.

const agent = join(import.meta.dirname, '../test/recording-agent.ts');
let relay: FakeRelay;
let frames: FrameRouter;
let daemon: Daemon;

afterEach(async () => {
  await daemon.stop();
  await relay.close();
  vi.unstubAllEnvs();
});

const { device, call, pair } = daemonDevice({
  daemon: () => daemon,
  relay: () => relay,
  frames: () => frames,
});

const setup = async () => {
  const { root, repos, repo } = await tempRepo();
  const inputs = join(root, 'inputs.jsonl');
  vi.stubEnv('FLUX_FAKE_INPUTS_FILE', inputs);
  relay = await startFakeRelay();
  frames = frameRouter(relay.nextFrame);
  daemon = await createDaemon({
    dataDir: join(root, 'data'),
    relayUrl: relay.url,
    reposDir: repos,
    daemonName: 'flux@test',
    pushSubject: 'mailto:ops@example.com',
    claudeCommand: agent,
    piCommand: agent,
    opencodeCommand: agent,
    claudeDir: join(root, 'claude'),
    home: root,
  });
  await daemon.start();
  await relay.host();
  const d = await device();
  await pair(d);
  const received = (): string[] =>
    (existsSync(inputs) ? readFileSync(inputs, 'utf8') : '')
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as string);
  return { d, repo, received };
};

// What each harness is given for a message: a stream-json line, an rpc line, an argument.
const carries = {
  claude: (line: string, prompt: string) =>
    line.startsWith('{"type":"user"') && line.includes(JSON.stringify(prompt)),
  pi: (line: string, prompt: string) =>
    line.startsWith('{"type":"prompt"') && line.includes(JSON.stringify(prompt)),
  opencode: (line: string, prompt: string) => line === prompt,
};

test.each(['claude', 'pi', 'opencode'] as const)(
  '%s is sent the words of each comment with its code, in order',
  async (harness) => {
    const { d, repo, received } = await setup();
    const { session } = (await call(d, 'sessions.create', { repo, branch: 'b', harness })) as {
      session: string;
    };
    const comment = async (path: string, text: string): Promise<string> => {
      const ref = { path, rev: 'worktree', range: { startLine: 1, endLine: 1 } };
      const added = (await call(d, 'comments.add', { session, ref, text })) as {
        commentId: string;
      };
      return added.commentId;
    };
    const commentIds = [
      await comment('missing.txt', 'Where did this go?'),
      await comment('README.md', 'Say more here'),
    ];
    await call(d, 'agent.send', { session, text: 'See my comments', commentIds });
    const prompt = [
      'See my comments',
      'My comment on missing.txt:1-1:',
      '> Where did this go?',
      '```missing.txt:1-1\n(unavailable)\n```',
      'My comment on README.md:1-1:',
      '> Say more here',
      '```README.md:1-1\n# app\n```',
    ].join('\n\n');
    await vi.waitFor(
      () => {
        expect(received().filter((line) => carries[harness](line, prompt))).toHaveLength(1);
      },
      { timeout: 10_000 },
    );
  },
);
