import type { ChangedFile, Requests } from '@flux/protocol';
import { changedFiles } from '@flux/protocol';

import { RepoError } from '../repos/repo-error.ts';
import { asNew } from './as-new.ts';
import { diffArgs } from './diff-args.ts';
import type { Look } from './look-into.ts';
import { mustBeDone } from './must-be-done.ts';
import { newFiles } from './new-files.ts';
import { pathText } from './path-text.ts';
import { type Pieces, readPieces } from './read-pieces.ts';
import { readRows, type Row } from './read-rows.ts';

export type ChangeAsked = Pick<Requests['diff.file']['params'], 'path' | 'was'>;

export interface Change extends Pick<Pieces, 'pieces' | 'isCut'> {
  readonly file: ChangedFile;
}

const { limits } = changedFiles;

const gone = (): RepoError =>
  new RepoError('This is not one of the changed files, or no longer.', 'not_found');

const changeOf = ({ path, was, kind, type }: Row, { pieces, isCut, isBinary }: Pieces): Change => ({
  file: {
    path: pathText.text(path),
    kind,
    ...(was !== undefined && { was: pathText.text(was) }),
    ...(type && { type }),
    ...(isBinary && { binary: true }),
  },
  pieces,
  isCut,
});

const ofNew = async ({ folder, run }: Look, named: string): Promise<Change> => {
  const ran = await run([...newFiles.args, '--', ...pathText.patterns(named)], limits.bytes);
  mustBeDone(ran);
  const row = newFiles.names(ran.output).find(({ path }) => pathText.text(path) === named);
  const file = row && (await newFiles.read(folder, row.path, limits.bytes));
  if (!row || !file) throw gone();
  const pieces = readPieces(asNew.patch(file), file.isCut);
  return changeOf({ ...row, ...(file.type && { type: file.type }) }, pieces);
};

// The lines of one changed file. What is asked for is held against what has changed, so nothing else
// can be read by it. Rejects with RepoError.
export const showChange = async (look: Look, { path, was }: ChangeAsked): Promise<Change> => {
  const names = was === undefined ? [path] : [path, was];
  if (!names.every((name) => pathText.isInside(name))) throw gone();
  const { run, base } = look;
  const asked = names.flatMap((name) => pathText.patterns(name));
  const ran = await run(diffArgs('--raw', '-z', base, '--', ...asked), limits.bytes);
  mustBeDone(ran);
  const rows = readRows(ran.output);
  const row = rows.find((one) => pathText.text(one.path) === path);
  if (!row) return ofNew(look, path);
  const both = [row.path, ...(row.was === undefined ? [] : [row.was])];
  const paths = both.map((one) => pathText.pattern(one));
  // A folder may have come where a file was, with files of its own.
  const inside = rows.length > 1 ? [`${pathText.pattern(row.path)}/**`] : [];
  const others = inside.map((one) => one.replace(':(glob)', ':(exclude,glob)'));
  const patch = await run(
    diffArgs('--patch', '-U3', base, '--', ...paths, ...others),
    limits.bytes,
  );
  mustBeDone(patch);
  return changeOf(row, readPieces(patch.output, patch.isCut === true));
};
