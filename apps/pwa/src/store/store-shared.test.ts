import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { base64 } from '../client/base64.ts';

// The shared folder's store calls (shared-actions.ts): the root kept from each answer, none from
// a daemon without the folder, and a download that refuses a file changing under it.

test('the root comes from shared.list; a daemon without it leaves it unknown', async () => {
  const box = await pairedStore([], {
    'shared.list': () => ({ root: '/srv/files', entries: [] }),
  });
  await box.store.refreshSharedRoot();
  expect(box.store.state.sharedRoot).toBe('/srv/files');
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
