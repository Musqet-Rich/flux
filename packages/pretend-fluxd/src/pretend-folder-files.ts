import type { FolderAsked, FolderFile, FrameError, Requests } from '@flux/protocol';
import { folderFiles } from '@flux/protocol';

import type { MadeUpFile } from './made-up-files.ts';
import { madeUpFiles } from './made-up-files.ts';
import { network } from './network.ts';
import { pieceOf } from './piece-of.ts';
import type { PretendSessions } from './pretend-sessions.ts';
import type { PretendShared } from './pretend-shared.ts';

export interface FoldersFrom {
  sessions: PretendSessions;
  shared: PretendShared;
}

type Answered<M extends 'files.list' | 'files.read' | 'files.sent'> =
  | { parts: Requests[M]['result'][] }
  | { error: FrameError };

const no = (code: string, text: string): { error: FrameError } => ({ error: { code, text } });
const gone = no('not_found', 'This is not in that folder, or no longer.');

const { limits } = folderFiles;

const boxes = new Set([network.harbour, network.workshop, network.attic]);

const filesOf = (
  { sessions, shared }: FoldersFrom,
  { session, box }: FolderAsked,
): readonly MadeUpFile[] | { error: FrameError } => {
  if (box !== undefined) {
    return boxes.has(box) ? shared.all() : no('not_found', 'there is no such box');
  }
  if (!sessions.has(session)) return no('not_found', 'there is no such session');
  return sessions.state(session)?.repo ? madeUpFiles.repo : madeUpFiles.plain;
};

const byText = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);

const inOrder = (a: FolderFile, b: FolderFile): number =>
  Number(b.type === 'folder') - Number(a.type === 'folder') ||
  byText(a.name.toLowerCase(), b.name.toLowerCase()) ||
  byText(a.name, b.name);

const list = (
  from: FoldersFrom,
  asked: Requests['files.list']['params'],
): Answered<'files.list'> => {
  const { path } = asked;
  const all = filesOf(from, asked);
  if ('error' in all) return all;
  const start = path === undefined ? '' : `${path}/`;
  const inside = all.filter((one) => one.path.startsWith(start));
  if (inside.length === 0) return gone;
  const rows = new Map<string, FolderFile>();
  for (const { path: whole, type, size } of inside) {
    const [name = '', ...below] = whole.slice(start.length).split('/');
    const isFolder = below.length > 0;
    rows.set(
      name,
      isFolder ? { name, type: 'folder' } : { name, type, ...(size !== undefined && { size }) },
    );
  }
  const files = [...rows.values()].toSorted(inOrder);
  const isCut = files.length > limits.names;
  return { parts: [{ files: files.slice(0, limits.names), ...(isCut && { cut: true }) }] };
};

// The next part, for as long as whoever asks has not got it all.
const read = (
  folders: FoldersFrom,
  asked: Requests['files.read']['params'],
): Answered<'files.read'> => {
  const { path, from, box } = asked;
  const all = filesOf(folders, asked);
  if ('error' in all) return all;
  const file = all.find((one) => one.path === path);
  if (box === undefined && (file?.size ?? 0) > limits.file) {
    return no('too_much', 'This file is larger than the 20 MB that Flux shows.');
  }
  if (!file?.content) return gone;
  return { parts: [{ ...pieceOf(file.content, from), version: 'made-up' }] };
};

// As the log says it, the newest first.
const sent = (
  { sessions }: FoldersFrom,
  { session }: Requests['files.sent']['params'],
): Answered<'files.sent'> =>
  sessions.has(session)
    ? { parts: [{ files: sessions.sent(session) }] }
    : no('not_found', 'there is no such session');

// What is in the folders of the sessions here, which nothing an agent does here changes, in the one that
// they share, and what the agents gave the person.
export const pretendFolderFiles: { list: typeof list; read: typeof read; sent: typeof sent } = {
  list,
  read,
  sent,
};
