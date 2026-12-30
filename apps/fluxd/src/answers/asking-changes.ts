import type { Requests } from '@flux/protocol';

import { folderOf } from './folder-of.ts';
import { inParts } from './in-parts.ts';
import type { Methods, ReadsFrom } from './reading.ts';
import { whyRefused } from './why-refused.ts';

type From = Pick<ReadsFrom, 'repos' | 'self' | 'store' | 'members'>;

const cutOr = (isCut: boolean): { cut?: true } => (isCut ? { cut: true } : {});

// What a session has changed in its files. Nothing of it goes into the log or is kept.
export const askingChanges = (from: From): Methods => {
  const { repos } = from;
  const list = async (folder: string): Promise<{ parts: Requests['diff.list']['result'][] }> => {
    const { since, files, isCut, isFiltered } = await repos.changes(folder);
    const more = {
      ...(since !== undefined && { since }),
      ...cutOr(isCut),
      ...(isFiltered && { filtered: true }),
    };
    return { parts: inParts(files).map((part) => Object.assign({ files: part }, more)) };
  };
  const show = async (
    folder: string,
    asked: Requests['diff.file']['params'],
  ): Promise<{ parts: Requests['diff.file']['result'][] }> => {
    const { file, pieces, isCut } = await repos.change(folder, asked);
    return {
      parts: inParts(pieces).map((part) => Object.assign({ file, pieces: part }, cutOr(isCut))),
    };
  };
  return {
    'diff.list': ({ session }) => {
      const folder = folderOf(from, session);
      return typeof folder === 'string' ? { later: list(folder).catch(whyRefused) } : folder;
    },
    'diff.file': (asked) => {
      const folder = folderOf(from, asked.session);
      return typeof folder === 'string' ? { later: show(folder, asked).catch(whyRefused) } : folder;
    },
  };
};
