import type { ChangedFile } from '@flux/protocol';
import { changedFiles } from '@flux/protocol';

import { countNew } from './count-new.ts';
import { diffArgs } from './diff-args.ts';
import type { Look } from './look-into.ts';
import { mustBeDone } from './must-be-done.ts';
import { newFiles } from './new-files.ts';
import { pathText } from './path-text.ts';
import { readCounts } from './read-counts.ts';
import { readRows } from './read-rows.ts';
import { usesFilters } from './uses-filters.ts';

export interface ChangeList {
  readonly since: string | undefined;
  readonly files: ChangedFile[];
  readonly isCut: boolean;
  // Some may be listed though they are the same.
  readonly isFiltered: boolean;
}

// Many times what a list can hold.
const enough = 4 * 1_048_576;

// What has changed in a folder, by path. Rejects with RepoError.
export const listChanges = async (look: Look): Promise<ChangeList> => {
  const { folder, run, base, since } = look;
  const [known, numbers, others, isFiltered] = await Promise.all([
    run(diffArgs('--raw', '-z', base, '--'), enough),
    run(diffArgs('--numstat', '-z', base, '--'), enough),
    run(newFiles.args, enough),
    usesFilters(look),
  ]);
  mustBeDone(known);
  mustBeDone(others);
  const rows = readRows(known.output);
  const paths = new Set(rows.map(({ path }) => path));
  const news = newFiles.names(others.output).filter(({ path }) => !paths.has(path));
  const isNew = new Set(news);
  const all = [...rows, ...news]
    .map((row) => ({ row, path: pathText.text(row.path) }))
    .toSorted((a, b) => (a.path < b.path ? -1 : 1));
  const listed = all.slice(0, changedFiles.limits.files);
  const fresh = await countNew(
    folder,
    listed.flatMap(({ row }) => (isNew.has(row) ? [row] : [])),
  );
  // If counting took too long, the list is still true without it.
  const counts = readCounts(numbers.output);
  return {
    since,
    files: listed.map(({ row: { path: bytes, was, kind, type }, path }) => ({
      path,
      kind,
      ...(was !== undefined && { was: pathText.text(was) }),
      ...(type && { type }),
      ...(fresh.get(bytes) ?? counts.get(bytes)),
    })),
    isCut: known.isCut === true || others.isCut === true || all.length > listed.length,
    isFiltered,
  };
};
