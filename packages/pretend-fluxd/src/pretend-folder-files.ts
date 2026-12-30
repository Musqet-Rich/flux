import type { FolderFile, FrameError, Requests } from '@flux/protocol';
import { folderFiles } from '@flux/protocol';

import type { MadeUpFile } from './made-up-files.ts';
import { madeUpFiles } from './made-up-files.ts';
import { pieceOf } from './piece-of.ts';
import type { PretendSessions } from './pretend-sessions.ts';

type Answered<M extends 'files.list' | 'files.read' | 'files.sent'> =
  | { parts: Requests[M]['result'][] }
  | { error: FrameError };

const no = (code: string, text: string): { error: FrameError } => ({ error: { code, text } });
const gone = no('not_found', 'This is not in the folder of the session, or no longer.');

const { limits } = folderFiles;

const filesOf = (
  sessions: PretendSessions,
  session: string,
): readonly MadeUpFile[] | { error: FrameError } => {
  if (!sessions.has(session)) return no('not_found', 'there is no such session');
  return sessions.state(session)?.repo ? madeUpFiles.repo : madeUpFiles.plain;
};

const byText = (a: string, b: string): number => (a === b ? 0 : a < b ? -1 : 1);

const inOrder = (a: FolderFile, b: FolderFile): number =>
  Number(b.type === 'folder') - Number(a.type === 'folder') ||
  byText(a.name.toLowerCase(), b.name.toLowerCase()) ||
  byText(a.name, b.name);

const list = (
  sessions: PretendSessions,
  { session, path }: Requests['files.list']['params'],
): Answered<'files.list'> => {
  const all = filesOf(sessions, session);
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
  sessions: PretendSessions,
  { session, path, from }: Requests['files.read']['params'],
): Answered<'files.read'> => {
  const all = filesOf(sessions, session);
  if ('error' in all) return all;
  const file = all.find((one) => one.path === path);
  if (file?.size !== undefined && file.size > limits.file) {
    return no('too_much', 'This file is larger than the 20 MB that Flux shows.');
  }
  if (!file?.content) return gone;
  return { parts: [{ ...pieceOf(file.content, from), version: 'made-up' }] };
};

// As the log says it, the newest first.
const sent = (
  sessions: PretendSessions,
  { session }: Requests['files.sent']['params'],
): Answered<'files.sent'> =>
  sessions.has(session)
    ? { parts: [{ files: sessions.sent(session) }] }
    : no('not_found', 'there is no such session');

// What is in the folders of the sessions here, which nothing an agent does here changes, and what the
// agents gave the person.
export const pretendFolderFiles: { list: typeof list; read: typeof read; sent: typeof sent } = {
  list,
  read,
  sent,
};
