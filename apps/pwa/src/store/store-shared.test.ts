import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { twoDaemons } from '../../test/two-daemons.ts';
import { until } from '../../test/until.ts';
import { base64 } from '../client/base64.ts';

// The shared folder's store calls (shared-actions.ts): the root kept from each answer, none from
// a daemon without the folder, and a download that refuses a file changing under it.

test('the root comes from shared.list; a daemon without it leaves it unknown', async () => {
  const box = await pairedStore([], {
    'shared.list': () => ({ root: '/srv/files', entries: [] }),
  });
  await box.store.refreshSharedRoot();
  expect(box.store.state.sharedRoot).toBe('/srv/files');
  // Known: a reconnect to the same daemon does not list the root again.
  await box.store.refreshSharedRoot();
  expect(box.calls('shared.list')).toHaveLength(1);
  box.store.stop();
  const old = await pairedStore();
  await old.store.refreshSharedRoot();
  expect(old.store.state.sharedRoot).toBeNull();
  old.store.stop();
});

test('a file whose size moves between slices is refused', async () => {
  let size = 4;
  const box = await pairedStore([], {
    'shared.read': (p) => {
      const slice = { content: base64.encode(new Uint8Array(2)), binary: true, size, mime: 'x/y' };
      size += 1;
      return { ...slice, truncated: p.offset === 0 };
    },
  });
  await expect(box.store.fetchShared('a.bin', () => {})).rejects.toThrow('changed while');
  box.store.stop();
});

test('a whole file comes back as one blob of its type, with progress to 1', async () => {
  const seen: number[] = [];
  const box = await pairedStore([], {
    'shared.read': () => ({
      content: base64.encode(new Uint8Array([7, 8])),
      binary: true,
      size: 2,
      mime: 'image/png',
    }),
  });
  const blob = await box.store.fetchShared('a.png', (f) => {
    seen.push(f);
  });
  expect(blob.type).toBe('image/png');
  expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([7, 8]);
  expect(seen).toEqual([1]);
  box.store.stop();
});

// Three two-byte slices of a six-byte file.
const thirds = (p: { offset?: number }) => ({
  content: base64.encode(new Uint8Array(2)),
  binary: true,
  size: 6,
  mime: 'x/y',
  truncated: (p.offset ?? 0) < 4,
});

// `thirds`, running `act` as the slice at `offset` is asked for.
const thirdsActingAt =
  (offset: number, act: () => void) =>
  (p: { offset?: number }): ReturnType<typeof thirds> => {
    if (p.offset === offset) act();
    return thirds(p);
  };

test('a download stops when another daemon opens midway, never mixing two boxes', async () => {
  const { work, hobby, make } = await twoDaemons.setup();
  const store = make();
  await store.pair('https://relay.example', work.link);
  await store.pair('https://relay.example', hobby.link);
  await store.switchDaemon(work.id);
  await until(() => store.state.daemon === 'work');
  const switching: Promise<unknown>[] = [];
  // The operator switches while the first box answers the second slice; that answer lands
  // after the first daemon is let go, and the third slice is never asked of anyone.
  work.handlers['shared.read'] = thirdsActingAt(2, () => {
    switching.push(store.switchDaemon(hobby.id));
  });
  hobby.handlers['shared.read'] = thirds;
  await expect(store.fetchShared('a.bin', () => {})).rejects.toThrow(
    'The daemon changed while a.bin was being read.',
  );
  await Promise.all(switching);
  expect(hobby.called('shared.read')).toEqual([]);
  store.stop();
});

test('a file too big to hold in memory is refused before any more is read', async () => {
  const box = await pairedStore([], {
    'shared.read': () => ({
      content: base64.encode(new Uint8Array(2)),
      binary: true,
      size: 300 * 1024 * 1024,
      mime: 'video/mp4',
      truncated: true,
    }),
  });
  await expect(box.store.fetchShared('big.mp4', () => {})).rejects.toThrow(
    'big.mp4 is 300 MiB, over the 256 MiB this app can download',
  );
  expect(box.calls('shared.read')).toHaveLength(1);
  box.store.stop();
});
