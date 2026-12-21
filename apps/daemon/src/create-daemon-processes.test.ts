import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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

// The process registry end to end (ADR 0063 § 14) on the real process table: the agent, spawned
// with its session's FLUX_SESSION, backgrounds a job in a session of its own from a process that
// exits at once, so the job is reparented to pid 1 outside the agent's group, as from a Claude
// shell, and only the registry can stop it. The job is listed, an interrupt, a clear and a
// restart leave it running, and the archive stops it.

const fake = join(import.meta.dirname, '../test/fake-claude.ts');
const fixture = join(import.meta.dirname, '../test/fixtures/claude/session-two-turns.jsonl');
let relay: FakeRelay;
let frames: FrameRouter;
let daemon: Daemon;
const jobs: number[] = [];

const groupOf = (pid: number): number =>
  Number(execFileSync('ps', ['-o', 'pgid=', '-p', String(pid)], { encoding: 'utf8' }).trim());

// The job's environment: /proc on Linux, the tail `ps -E` adds to the command on macOS.
const envOf = (pid: number): string =>
  process.platform === 'linux'
    ? readFileSync(`/proc/${pid}/environ`, 'utf8')
    : execFileSync('ps', ['-E', '-ww', '-p', String(pid), '-o', 'command='], { encoding: 'utf8' });

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

afterEach(async () => {
  await daemon.stop();
  await relay.close();
  delete process.env['FLUX_FAKE_FIXTURE'];
  delete process.env['FLUX_FAKE_BACKGROUND_FILE'];
  for (const pid of jobs.splice(0)) if (alive(pid)) process.kill(pid, 'SIGKILL');
});

const { device, call, untilEvent, pair } = daemonDevice({
  daemon: () => daemon,
  relay: () => relay,
  frames: () => frames,
});

const setup = async () => {
  const { root, repos, repo } = await tempRepo();
  process.env['FLUX_FAKE_FIXTURE'] = fixture;
  process.env['FLUX_FAKE_BACKGROUND_FILE'] = join(root, 'job.pid');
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
    closeGraceMs: 200,
  });
  await daemon.start();
  await relay.host();
  const d = await device();
  await pair(d);
  await call(d, 'hello', { protocol: 1 });
  const created = (await call(d, 'sessions.create', { repo, branch: 'b', harness: 'claude' })) as {
    session: string;
  };
  return { d, session: created.session, pidFile: join(root, 'job.pid') };
};

type Device = Awaited<ReturnType<typeof device>>;

const listed = async (d: Device, session: string): Promise<number[]> => {
  const { processes } = (await call(d, 'process.list', { session })) as {
    processes: { pid: number }[];
  };
  return processes.map((p) => p.pid);
};

test('a backgrounded job is listed, outlives an interrupt, a clear and a restart, and goes with the archive', async () => {
  const { d, session, pidFile } = await setup();
  await call(d, 'agent.send', { session, text: 'go' });
  await untilEvent(d, 'turn.ended');
  const job = Number(readFileSync(pidFile, 'utf8'));
  jobs.push(job);
  expect(groupOf(job)).toBe(job);
  // Marked with its session; the control socket stays with the MCP server.
  expect(envOf(job)).toContain(`FLUX_SESSION=${session}`);
  expect(envOf(job)).not.toContain('FLUX_CONTROL_SOCKET=');
  expect(await listed(d, session)).toContain(job);

  await call(d, 'agent.interrupt', { session });
  await call(d, 'sessions.clear', { session });
  await call(d, 'sessions.restart', { session });
  expect(alive(job)).toBe(true);
  // Kept while the agent is gone: the job still carries the session's marker.
  expect(await listed(d, session)).toContain(job);

  await call(d, 'sessions.archive', { session });
  expect(alive(job)).toBe(false);
}, 30_000);

test('process.stop stops a recorded job and refuses a pid not recorded under the session', async () => {
  const { d, session, pidFile } = await setup();
  await call(d, 'agent.send', { session, text: 'go' });
  await untilEvent(d, 'turn.ended');
  const job = Number(readFileSync(pidFile, 'utf8'));
  jobs.push(job);
  expect(await listed(d, session)).toContain(job);
  await expect(call(d, 'process.stop', { session, pid: process.pid })).rejects.toThrow(
    /^not_found: no process/u,
  );
  await call(d, 'process.stop', { session, pid: job });
  expect(alive(job)).toBe(false);
  expect(await listed(d, session)).not.toContain(job);
}, 30_000);
