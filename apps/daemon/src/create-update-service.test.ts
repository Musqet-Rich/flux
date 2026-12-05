import type { Ephemeral, FluxEvent } from '@flux/protocol';
import { chmod, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import { signedRelease } from '../test/signed-release.ts';
import type { HostTransport } from './connect-relay.ts';
import { createUpdateService } from './create-update-service.ts';
import type { SelfUpdate } from './self-update-marker.ts';
import { selfUpdateMarker } from './self-update-marker.ts';

// The self-update service (ADR 0022, ADR 0048) over a release signed for the test and an install
// directory of its own: one update at a time, the wait for busy sessions and the operator's now,
// the marker the stop leaves, and the message each session gets after the restart.

const target = '99.0.0';

const event = (session: string, type: string, payload: object): FluxEvent =>
  ({ session, seq: 1, at: '', type, payload }) as unknown as FluxEvent;
const state = (session: string, s: string) => event(session, 'session.state', { state: s });

const rig = async (dataAt?: string) => {
  const distDir = await signedRelease.distDir();
  const dataDir = dataAt ?? (await mkdtemp(join(tmpdir(), 'flux-data-')));
  const emitted: Ephemeral[] = [];
  const writes: { session: string; text: string }[] = [];
  const exited = Promise.withResolvers<number>();
  const stop = vi.fn<() => Promise<void>>(() => Promise.resolve());
  const transport = {
    broadcast: (frame: { data: Ephemeral }) => {
      emitted.push(frame.data);
      return Promise.resolve();
    },
  } as unknown as HostTransport;
  const pending = new Set<string>();
  // The box's write as the supervisor makes it: its row is logged and read back, and it waits for
  // a turn while the session is in `pending`.
  const write = (session: string, text: string): Promise<unknown> => {
    writes.push({ session, text });
    service.observe(event(session, 'msg.user', { text }));
    return Promise.resolve();
  };
  const service = createUpdateService(
    { distDir, dataDir },
    () => transport,
    stop,
    { write, pending: (session) => pending.has(session) },
    {
      fetch: signedRelease.fetch(signedRelease.assets(target)),
      keys: signedRelease.trusted,
      exit: (code) => {
        exited.resolve(code);
      },
    },
  );
  const phases = () => emitted.map((e) => (e.type === 'update.progress' ? e.phase : e.type));
  const done = exited.promise;
  return { service, distDir, dataDir, emitted, writes, stop, phases, pending, exited: done };
};

test('one update at a time: the same version changes nothing, another is refused', async () => {
  const r = await rig();
  expect(r.service.apply(target)).toBeNull();
  expect(r.service.apply(target)).toBeNull();
  expect(r.service.apply('98.0.0')).toBe(target);
  expect(await r.exited).toBe(0);
  expect(r.stop).toHaveBeenCalledTimes(1);
  expect(await readFile(join(r.distDir, 'index.mjs'), 'utf8')).toBe('new index.mjs');
});

test('the real path: wait for a busy session, mark what it stops, tell it after', async () => {
  const r = await rig();
  r.service.observe(state('busy', 'running'));
  r.service.observe(state('idle', 'running'));
  r.service.observe(state('idle', 'idle'));
  r.service.observe(state('gone', 'running'));
  r.service.exited('gone', true);
  r.service.apply(target);
  await vi.waitFor(() => {
    expect(r.writes.map((w) => w.session)).toEqual(['busy']);
  });
  expect(r.writes[0]?.text).toContain(`to ${target}`);
  expect(r.emitted.at(-1)).toMatchObject({ phase: 'draining', target, busy: 1 });
  // A `now` for another version does not end this one's wait.
  expect(r.service.apply('98.0.0', true)).toBe(target);
  expect(r.phases()).not.toContain('installing');
  // The turn ends, but the warning still waits for a turn of its own: the update waits for it.
  r.pending.add('busy');
  r.service.observe(state('busy', 'idle'));
  expect(r.phases()).not.toContain('installing');
  r.service.observe(state('busy', 'running'));
  r.pending.delete('busy');
  r.service.observe(state('busy', 'idle'));
  expect(await r.exited).toBe(0);
  expect(r.phases()).toEqual(['fetching', 'verifying', 'draining', 'installing', 'restarting']);
  const updated = selfUpdateMarker.consume(r.dataDir, new Date());
  expect(updated?.to).toBe(target);
  expect(updated?.sessions).toEqual([
    { session: 'busy', tasks: [], asking: false, idle: true, running: false },
    { session: 'idle', tasks: [], asking: false, idle: true, running: false },
  ]);
  r.writes.length = 0;
  await r.service.tell(updated as SelfUpdate, ['busy']);
  expect(r.writes.map((w) => w.session)).toEqual(['busy', 'idle']);
  expect(r.writes[0]?.text).toContain('Your manager has been told you restarted');
  expect(r.writes[1]?.text).toContain('Otherwise end your turn.');
});

test('a swap that fails after the wait tells each warned session the update is off', async () => {
  const r = await rig();
  r.service.observe(state('busy', 'running'));
  r.service.observe(state('asking', 'running'));
  r.service.observe(state('asking', 'waiting_user'));
  r.service.observe(state('idle', 'idle'));
  await chmod(r.distDir, 0o555);
  try {
    r.service.apply(target);
    await vi.waitFor(() => {
      expect(r.writes).toHaveLength(1);
    });
    r.service.observe(state('busy', 'idle'));
    r.service.apply(target, true);
    await vi.waitFor(() => {
      expect(r.emitted.at(-1)).toEqual({ type: 'update.failed', reason: 'disk_error' });
    });
  } finally {
    await chmod(r.distDir, 0o755);
  }
  // Only the session the wait warned is told; the one on an ask and the idle one never were.
  // The run is over: a new update may start. It fails at its download here, and once it has, any
  // note the first run queued has landed.
  r.emitted.length = 0;
  expect(r.service.apply('98.0.0')).toBeNull();
  await vi.waitFor(() => {
    expect(r.emitted.at(-1)?.type).toBe('update.failed');
  });
  expect(r.writes.map((w) => w.session)).toEqual(['busy', 'busy']);
  expect(r.writes[1]?.text).toContain('did not happen');
  expect(r.stop).not.toHaveBeenCalled();
});

test('a swap that fails after a now that skipped the wait tells no one', async () => {
  const r = await rig();
  r.service.observe(state('busy', 'running'));
  await chmod(r.distDir, 0o555);
  try {
    r.service.apply(target, true);
    await vi.waitFor(() => {
      expect(r.emitted.at(-1)).toEqual({ type: 'update.failed', reason: 'disk_error' });
    });
  } finally {
    await chmod(r.distDir, 0o755);
  }
  // Once a later run has failed too, any note the first queued has landed.
  r.emitted.length = 0;
  r.service.apply('98.0.0');
  await vi.waitFor(() => {
    expect(r.emitted.at(-1)?.type).toBe('update.failed');
  });
  expect(r.writes).toEqual([]);
});

test('a marker that cannot be written is logged, and the stop goes ahead', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const r = await rig(join(tmpdir(), 'flux-no-such-dir', 'nested'));
  r.service.apply(target, true);
  expect(await r.exited).toBe(0);
  expect(r.stop).toHaveBeenCalledTimes(1);
  expect(error).toHaveBeenCalledWith(expect.stringContaining('self-update marker not written'));
  error.mockRestore();
});

test('the operator’s now ends the wait with the session still busy', async () => {
  const r = await rig();
  r.service.observe(state('busy', 'running'));
  r.service.apply(target);
  await vi.waitFor(() => {
    expect(r.writes).toHaveLength(1);
  });
  expect(r.service.apply(target, true)).toBeNull();
  expect(await r.exited).toBe(0);
  const updated = selfUpdateMarker.consume(r.dataDir, new Date());
  expect(updated?.sessions).toEqual([
    { session: 'busy', tasks: [], asking: false, idle: false, running: true },
  ]);
});

test('now with no update running starts one that does not wait', async () => {
  const r = await rig();
  r.service.observe(state('busy', 'running'));
  expect(r.service.apply(target, true)).toBeNull();
  expect(await r.exited).toBe(0);
  expect(r.writes).toEqual([]);
  expect(r.phases()).not.toContain('draining');
});

test('a dev build installs nothing', async () => {
  const exit = vi.fn<(code: number) => void>();
  const service = createUpdateService(
    { distDir: null },
    () => ({}) as unknown as HostTransport,
    () => Promise.resolve(),
    { write: () => Promise.resolve(), pending: () => false },
    { exit },
  );
  expect(service.apply(target)).toBeNull();
  await Promise.resolve();
  expect(exit).not.toHaveBeenCalled();
});
