import type { SharedContent, SharedEntry, SharedFile } from '@flux/protocol';

import { base64 } from '../client/base64.ts';
import { ClientError } from '../client/client-error.ts';
import { boxLink } from './box-link.ts';
import type { StoreInternals } from './store-state.ts';

// The shared folder's calls (ADR 0063 § 9, protocol.md § 7 `shared.*`), read-only. Each answer
// carries the folder's root, which is kept in `state.sharedRoot` so the chat can link a path to
// it; the root follows the daemon's setting, so the latest answer wins. The list, recent and
// read calls reject, for the Shared view to show why; `refreshSharedRoot` never does.

export interface SharedActions {
  // Reads the root (`shared.list` of the root) into `state.sharedRoot`. A failure keeps what is
  // known: a daemon that predates the folder answers `not_found` and its root stays null.
  refreshSharedRoot: () => Promise<void>;
  listShared: (path: string) => Promise<SharedEntry[]>;
  recentShared: () => Promise<SharedFile[]>;
  // A file as `shared.read` gives it whole (text up to 1 MiB, `truncated` past that).
  readShared: (path: string) => Promise<SharedContent>;
  // The whole file, a slice at a time (`shared.read` with `offset`), as a Blob of its type. A
  // file that changes size while it is read, or a switch of daemon midway, is refused rather
  // than saved half one, half the other.
  fetchShared: (path: string, onProgress: (fraction: number) => void) => Promise<Blob>;
}

const keepRoot = (i: StoreInternals, link: StoreInternals['link'], root: string): void => {
  if (i.link === link) i.state.sharedRoot = root;
};

const refreshRoot = async (i: StoreInternals): Promise<void> => {
  const link = i.link;
  try {
    const { root } = await boxLink.call(i, 'shared.list', { path: '' });
    keepRoot(i, link, root);
  } catch {
    // Nothing to show: the tab and the links wait for an answer.
  }
};

// One slice after another from `offset`, each checked against the first's size.
const fetchBlob = async (
  i: StoreInternals,
  path: string,
  onProgress: (fraction: number) => void,
): Promise<Blob> => {
  const link = i.link;
  const head = await boxLink.call(i, 'shared.read', { path, offset: 0 });
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  const take = async (slice: SharedContent): Promise<void> => {
    if (slice.size !== head.size) {
      throw new ClientError('conflict', `${path} changed while it was being read`);
    }
    const bytes = base64.decode(slice.content);
    parts.push(bytes);
    offset += bytes.length;
    onProgress(head.size === 0 ? 1 : Math.min(1, offset / head.size));
    if (slice.truncated !== true || bytes.length === 0) return;
    // Every slice from the daemon the first came from, never half from another box.
    if (i.link !== link) throw new ClientError('offline', 'Another daemon was opened.');
    await take(await boxLink.call(i, 'shared.read', { path, offset }));
  };
  await take(head);
  if (offset !== head.size) {
    throw new ClientError('internal', `${path} ended after ${offset} of ${head.size} bytes`);
  }
  return new Blob(parts, { type: head.mime });
};

export const sharedActions = (i: StoreInternals): SharedActions => ({
  refreshSharedRoot: () => refreshRoot(i),
  listShared: async (path) => {
    const link = i.link;
    const { root, entries } = await boxLink.call(i, 'shared.list', { path });
    keepRoot(i, link, root);
    return entries;
  },
  recentShared: async () => {
    const link = i.link;
    const { root, files } = await boxLink.call(i, 'shared.recent', {});
    keepRoot(i, link, root);
    return files;
  },
  readShared: (path) => boxLink.call(i, 'shared.read', { path }),
  fetchShared: (path, onProgress) => fetchBlob(i, path, onProgress),
});
