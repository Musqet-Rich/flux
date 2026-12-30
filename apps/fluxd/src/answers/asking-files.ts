import type { FolderAsked, FrameError, Requests } from '@flux/protocol';

import type { Files } from '../files/open-files.ts';
import { folderOf } from './folder-of.ts';
import { inParts } from './in-parts.ts';
import type { Methods, ReadsFrom } from './reading.ts';
import { refusal as no } from './refusal.ts';
import { sentFiles } from './sent-files.ts';
import { whereIs } from './where-is.ts';
import { whyRefused } from './why-refused.ts';

type From = Pick<ReadsFrom, 'repos' | 'self' | 'store' | 'members'>;
type InOne = Pick<Files['shared'], 'list' | 'read'>;

const listed = async (
  list: ReturnType<InOne['list']>,
): Promise<{ parts: Requests['files.list']['result'][] }> => {
  const { files, isCut } = await list;
  return {
    parts: inParts(files).map((part) => (isCut ? { files: part, cut: true } : { files: part })),
  };
};

// The folder that is asked about: that of a session, or the one that the sessions of this box share.
const asked = (from: From, { session, box }: FolderAsked): InOne | { error: FrameError } => {
  const { files } = from.repos;
  if (box !== undefined) {
    const where = whereIs(from, box);
    if (where === 'away') return no('away', 'that box cannot be reached now');
    return where === 'here' ? files.shared : no('not_found', 'there is no such box');
  }
  const folder = folderOf(from, session);
  if (typeof folder !== 'string') return folder;
  return {
    list: (path) => files.list(folder, path),
    read: (part) => files.read(folder, part),
  };
};

// The files in the folder of a session and in the shared one, of which nothing goes into the log or is
// kept, and those that an agent gave the person.
export const askingFiles = (from: From): Methods => ({
  'files.sent': ({ session }) => sentFiles(from, session),
  'files.list': (params) => {
    const folder = asked(from, params);
    if ('error' in folder) return folder;
    return { later: listed(folder.list(params.path)).catch(whyRefused) };
  },
  'files.read': (params) => {
    const folder = asked(from, params);
    if ('error' in folder) return folder;
    const part = folder.read({ path: params.path, from: params.from });
    return { later: part.then((one) => ({ parts: [one] })).catch(whyRefused) };
  },
});
