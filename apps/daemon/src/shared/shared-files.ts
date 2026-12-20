import type { SharedContent, SharedEntry, SharedFile } from '@flux/protocol';
import { attachment } from '@flux/protocol';
import type { Dirent, Stats } from 'node:fs';
import { mkdir, open, readdir, realpath, stat } from 'node:fs/promises';
import { basename, isAbsolute, join, sep } from 'node:path';

import { DaemonError } from '../daemon-error.ts';
import { fileContent } from '../file-content.ts';
import { mimeFromName } from '../mime-from-name.ts';
import { realInside } from '../real-inside.ts';

// The shared folder's reads (ADR 0063 § 9, protocol.md § 7 `shared.*`). Read-only. A containment
// boundary: a path from a device is relative to the root, carries no `..` segment, and must still
// resolve inside the root's real path once its symlinks are followed (real-inside.ts). A symlink
// in a listing is shown only when its target is inside the root too; Recent follows none.

// Recent walks at most this many entries, so a huge folder answers quickly with a partial list.
const walkCap = 10_000;
const recentCap = 50;
// A listing returns at most this many entries (about 90 bytes each), so one frame stays well under
// the relay's 1 MiB.
const listCap = 5000;
// A download slice: base64 of incompressible bytes must still fit in one frame, as `attach.read`.
const sliceBytes = attachment.limits.readBytes;

const refuse = (message: string): DaemonError => new DaemonError('bad_params', message);

// The root, made on first use.
const ready = async (root: string): Promise<string> => {
  await mkdir(root, { recursive: true });
  return realpath(root);
};

// The lexical rules first, then the symlink-resolving one.
const resolveIn = async (root: string, path: string): Promise<string> => {
  if (isAbsolute(path)) throw refuse('path must be relative to the shared folder');
  if (path.split(/[/\\]/u).includes('..')) throw refuse('path must not contain ..');
  return (await realInside(root, path === '' ? '.' : path)).real;
};

const statOf = async (path: string): Promise<Stats | null> => {
  try {
    return await stat(path);
  } catch {
    return null;
  }
};

const underRoot = (rootReal: string, path: string): boolean =>
  path === rootReal || path.startsWith(rootReal + sep);

// An entry's own facts, a symlink's taken from its target, which must be inside the root.
const entryOf = async (
  rootReal: string,
  dir: string,
  dirent: Dirent,
): Promise<SharedEntry | null> => {
  const full = join(dir, dirent.name);
  if (dirent.isSymbolicLink()) {
    const target = await realpath(full).catch(() => null);
    if (target === null || !underRoot(rootReal, target)) return null;
  }
  const info = await statOf(full);
  if (info === null || !(info.isFile() || info.isDirectory())) return null;
  return {
    name: dirent.name,
    kind: info.isDirectory() ? 'dir' : 'file',
    size: info.isDirectory() ? 0 : info.size,
    modifiedAt: info.mtime.toISOString(),
  };
};

const byKindThenName = (a: SharedEntry, b: SharedEntry): number =>
  a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1;

const list = async (root: string, path: string): Promise<SharedEntry[]> => {
  const rootReal = await ready(root);
  const dir = await resolveIn(root, path);
  const info = await statOf(dir);
  if (info === null) throw new DaemonError('not_found', `no such folder ${path}`);
  if (!info.isDirectory()) throw refuse(`${path} is not a folder`);
  const dirents = await readdir(dir, { withFileTypes: true });
  const entries = await Promise.all(dirents.map((d) => entryOf(rootReal, dir, d)));
  return entries
    .filter((e): e is SharedEntry => e !== null)
    .toSorted(byKindThenName)
    .slice(0, listCap);
};

interface Found {
  path: string;
  size: number;
  mtime: Date;
}

interface Level {
  dirs: string[];
  files: string[];
}

// One directory's real subdirectories and regular files, as paths from the root.
const children = async (rootReal: string, rel: string): Promise<Level> => {
  const dirents = await readdir(join(rootReal, rel), { withFileTypes: true }).catch(() => []);
  const path = (d: Dirent): string => (rel === '' ? d.name : `${rel}/${d.name}`);
  return {
    dirs: dirents.filter((d) => d.isDirectory()).map((d) => path(d)),
    files: dirents.filter((d) => d.isFile()).map((d) => path(d)),
  };
};

const found = async (rootReal: string, path: string): Promise<Found | null> => {
  const info = await statOf(join(rootReal, path));
  return info === null ? null : { path, size: info.size, mtime: info.mtime };
};

// Breadth first, a level at a time, over real directories and regular files only, until the walk
// cap is reached.
const walk = async (rootReal: string, level: string[], seen = 0): Promise<Found[]> => {
  if (level.length === 0 || seen >= walkCap) return [];
  const read = await Promise.all(level.map((rel) => children(rootReal, rel)));
  const files = read.flatMap((l) => l.files).slice(0, walkCap - seen);
  const dirs = read.flatMap((l) => l.dirs).slice(0, Math.max(0, walkCap - seen - files.length));
  const here = await Promise.all(files.map((f) => found(rootReal, f)));
  const deeper = await walk(rootReal, dirs, seen + files.length + dirs.length);
  return [...here.filter((f): f is Found => f !== null), ...deeper];
};

const recent = async (
  root: string,
  limit: number,
  writerOf: (real: string) => { session: string; title?: string } | undefined,
): Promise<SharedFile[]> => {
  const rootReal = await ready(root);
  const all = await walk(rootReal, ['']);
  const newest = all
    .toSorted((a, b) => b.mtime.getTime() - a.mtime.getTime())
    .slice(0, Math.min(limit, recentCap));
  return newest.map((f): SharedFile => {
    const writer = writerOf(join(rootReal, f.path));
    const file: SharedFile = { path: f.path, size: f.size, modifiedAt: f.mtime.toISOString() };
    if (writer !== undefined) file.writer = writer;
    return file;
  });
};

// Up to `length` raw bytes from `offset`, so no read holds more than one frame's worth.
const bytesAt = async (real: string, offset: number, length: number): Promise<Buffer> => {
  const handle = await open(real, 'r');
  try {
    const buffer = Buffer.alloc(Math.max(0, length));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
};

// A slice of raw bytes from `offset`, at most `sliceBytes`, for a download of any size.
const slice = async (real: string, offset: number, size: number): Promise<SharedContent> => {
  const data = await bytesAt(real, offset, Math.min(sliceBytes, size - offset));
  const truncated = offset + data.length < size;
  const content = data.toString('base64');
  return { content, binary: true, truncated, size, mime: mimeFromName(basename(real)) };
};

const decoder = new TextDecoder('utf-8', { fatal: true });

// The head of a file too big to send whole, as text: a multi-byte character the cut split is
// dropped (up to 3 bytes). Null when it is not text, as `fileContent` decides.
const headText = (data: Buffer): string | null => {
  if (data.subarray(0, 8000).includes(0)) return null;
  const cuts = [0, 1, 2, 3].map((n) => data.subarray(0, data.length - n));
  for (const cut of cuts) {
    try {
      return decoder.decode(cut);
    } catch {
      // Try one byte shorter.
    }
  }
  return null;
};

// No offset: text up to the content cap, as `fs.read` (a whole file carries its hash), and
// anything else as the first download slice. Never reads more than the cap into memory.
const head = async (real: string, size: number): Promise<SharedContent> => {
  const mime = mimeFromName(basename(real));
  const data = await bytesAt(real, 0, Math.min(fileContent.cap, size));
  if (size <= fileContent.cap) {
    const whole = fileContent.fromBytes(data);
    return whole.binary ? slice(real, 0, size) : { ...whole, size, mime };
  }
  const text = headText(data);
  if (text === null) return slice(real, 0, size);
  return { content: text, binary: false, truncated: true, size, mime };
};

const read = async (root: string, path: string, offset?: number): Promise<SharedContent> => {
  await ready(root);
  const real = await resolveIn(root, path);
  const info = await statOf(real);
  if (info === null) throw new DaemonError('not_found', `no such file ${path}`);
  if (!info.isFile()) throw refuse(`${path} is not a file`);
  return offset === undefined ? head(real, info.size) : slice(real, offset, info.size);
};

export const sharedFiles: {
  ready: typeof ready;
  list: typeof list;
  recent: typeof recent;
  read: typeof read;
} = { ready, list, recent, read };
