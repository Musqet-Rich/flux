import type { FrameError, Requests } from '@flux/protocol';

import { RepoError } from '../repos/repo-error.ts';
import { inParts } from './in-parts.ts';
import type { Methods, ReadsFrom } from './reading.ts';
import { refusal as no } from './refusal.ts';
import { whereIs } from './where-is.ts';

type From = Pick<ReadsFrom, 'repos' | 'self' | 'store' | 'members'>;

// Its text is only what Flux says itself, with nothing of the repo in it.
const why = (error: unknown): { error: FrameError } => {
  if (error instanceof RepoError) return no(error.code, error.message);
  throw error;
};

const folderOf = (from: From, session: string): string | { error: FrameError } => {
  const where = whereIs(from, session);
  if (where === 'away') return no('away', 'the box of this session cannot be reached now');
  if (where === 'nowhere') return no('not_found', 'there is no such session');
  const folder = from.store.values('session.state', session)[0]?.body.folder;
  return folder ?? no('no_folder', 'this session has no folder yet');
};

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
      return typeof folder === 'string' ? { later: list(folder).catch(why) } : folder;
    },
    'diff.file': (asked) => {
      const folder = folderOf(from, asked.session);
      return typeof folder === 'string' ? { later: show(folder, asked).catch(why) } : folder;
    },
  };
};
