import type { Requests } from '@flux/protocol';

import { folderOf } from './folder-of.ts';
import { inParts } from './in-parts.ts';
import type { Methods, ReadsFrom } from './reading.ts';
import { sentFiles } from './sent-files.ts';
import { whyRefused } from './why-refused.ts';

type From = Pick<ReadsFrom, 'repos' | 'self' | 'store' | 'members'>;

// The files in the folder of a session, of which nothing goes into the log or is kept, and those that
// its agent gave the person.
export const askingFiles = (from: From): Methods => {
  const { files } = from.repos;
  const list = async (
    folder: string,
    path: string | undefined,
  ): Promise<{ parts: Requests['files.list']['result'][] }> => {
    const { files: all, isCut } = await files.list(folder, path);
    return {
      parts: inParts(all).map((part) => (isCut ? { files: part, cut: true } : { files: part })),
    };
  };
  return {
    'files.sent': ({ session }) => sentFiles(from, session),
    'files.list': ({ session, path }) => {
      const folder = folderOf(from, session);
      return typeof folder === 'string' ? { later: list(folder, path).catch(whyRefused) } : folder;
    },
    'files.read': ({ session, ...asked }) => {
      const folder = folderOf(from, session);
      if (typeof folder !== 'string') return folder;
      const part = files.read(folder, asked);
      return { later: part.then((one) => ({ parts: [one] })).catch(whyRefused) };
    },
  };
};
