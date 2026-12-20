import { guards } from './guards.ts';
import type { FileContent } from './rpc-methods.ts';

// The shared folder (ADR 0063 § 9, protocol.md § 7): one folder per daemon, set by the
// `sharedFolder` setting, where sessions leave deliverables for the operator. Read-only. Every
// `path` is relative to the folder's root; an absolute path, a `..` segment, or a path that
// resolves (through a symlink) outside the root is refused with `bad_params`. A prefix of its
// own because `fs.*` are per-session worktree calls.

// A file or directory in the shared folder. `size` is in bytes; `modifiedAt` is ISO 8601.
export interface SharedEntry {
  name: string;
  kind: 'file' | 'dir';
  size: number;
  modifiedAt: string;
}

// A file as `shared.recent` lists it: `path` from the root, and the session whose own Write or
// Edit tool call last wrote it. A file written another way (a shell command, by hand) has none;
// `title` is absent once the writing session is gone.
export interface SharedFile {
  path: string;
  size: number;
  modifiedAt: string;
  writer?: { session: string; title?: string };
}

// `shared.read` is `fs.read`'s result plus the file's whole size and media type. With `offset`
// the content is always base64 (`binary`), the raw bytes from `offset`, at most `FileContent`'s
// 1 MiB cap, with `truncated` set while more remain and no `hash`; a device downloads a file of
// any size that way, a slice at a time.
export type SharedContent = FileContent & { size: number; mime: string };

export interface SharedMethods {
  // The root's absolute path on the box, so a device can tell a shared path in an agent's text,
  // and the directory's entries, directories first then by name.
  'shared.list': {
    params: { path: string };
    result: { root: string; entries: SharedEntry[] };
  };
  // The newest files anywhere under the root, newest first, at most `limit` (default and cap 50).
  'shared.recent': { params: { limit?: number }; result: { root: string; files: SharedFile[] } };
  'shared.read': { params: { path: string; offset?: number }; result: SharedContent };
}

const { isString, isInteger, isRecord, isOneOf, isOptional, isArrayOf, isBoolean } = guards;

type Params = { [M in keyof SharedMethods]: (v: unknown) => v is SharedMethods[M]['params'] };
type Results = { [M in keyof SharedMethods]: (v: unknown) => v is SharedMethods[M]['result'] };

const isCount = (v: unknown): v is number => isInteger(v, 1);
const isOffset = (v: unknown): v is number => isInteger(v, 0);

const params: Params = {
  'shared.list': (v): v is SharedMethods['shared.list']['params'] =>
    isRecord(v) && isString(v['path']),
  'shared.recent': (v): v is SharedMethods['shared.recent']['params'] =>
    isRecord(v) && isOptional(v['limit'], isCount),
  'shared.read': (v): v is SharedMethods['shared.read']['params'] =>
    isRecord(v) && isString(v['path']) && isOptional(v['offset'], isOffset),
};

const isEntry = (v: unknown): v is SharedEntry =>
  isRecord(v) &&
  isString(v['name']) &&
  isOneOf(v['kind'], ['file', 'dir']) &&
  isInteger(v['size'], 0) &&
  isString(v['modifiedAt']);

const isWriter = (v: unknown): v is SharedFile['writer'] =>
  isRecord(v) && isString(v['session']) && isOptional(v['title'], isString);

const isFile = (v: unknown): v is SharedFile =>
  isRecord(v) &&
  isString(v['path']) &&
  isInteger(v['size'], 0) &&
  isString(v['modifiedAt']) &&
  isOptional(v['writer'], isWriter);

const results: Results = {
  'shared.list': (v): v is SharedMethods['shared.list']['result'] =>
    isRecord(v) && isString(v['root']) && isArrayOf(v['entries'], isEntry),
  'shared.recent': (v): v is SharedMethods['shared.recent']['result'] =>
    isRecord(v) && isString(v['root']) && isArrayOf(v['files'], isFile),
  'shared.read': (v): v is SharedContent =>
    isRecord(v) &&
    isString(v['content']) &&
    isBoolean(v['binary']) &&
    isOptional(v['hash'], isString) &&
    isOptional(v['truncated'], isBoolean) &&
    isInteger(v['size'], 0) &&
    isString(v['mime']),
};

export const sharedMethods: { params: Params; results: Results } = { params, results };
