import { cutEnds } from '../chat/cut-ends.ts';
import type { Watchable } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import type { KeptLines } from './kept-lines.ts';
import { keptLines } from './kept-lines.ts';
import type { RepoChoice } from './repo-choice.ts';
import { repoChoice } from './repo-choice.ts';

export interface Choice {
  // Missing: the one Flux starts sessions with if nobody chose.
  agent?: string | undefined;
  model: string | null;
  effort: string | null;
}

// What is written and chosen for a session that is not there yet.
export interface NewFields {
  draft: Watchable<string>;
  folder: Watchable<string>;
  // Whether that is what was chosen, also while nothing is written yet.
  isInFolder: Watchable<boolean>;
  // The repo to work in, in place of a folder, and its branch if one is named.
  repo: Watchable<RepoChoice>;
  branch: Watchable<string>;
  // The box that was chosen, if any was.
  box: Watchable<string | null>;
  // The model and effort that were chosen, `null` for the default.
  choice: Watchable<Choice>;
  // Whom it is to report to, as `underWhom` has it. `null`: nobody.
  under: Watchable<string | null>;
  // What was filled in at the lines that are not chosen now.
  kept: KeptLines;
}

const byDefault: Choice = { model: null, effort: null };

const make = (): NewFields => {
  const fields = {
    draft: watched(''),
    folder: watched(''),
    isInFolder: watched(false),
    repo: watched<RepoChoice>(repoChoice.none),
    branch: watched(''),
    box: watched<string | null>(null),
    choice: watched(byDefault),
    under: watched<string | null>(null),
  };
  return { ...fields, kept: keptLines(fields) };
};

// For the next one, on the same box. What was written after the time of `sent` had run out is for
// another one, and stays.
const empty = (fields: NewFields, sent: string): void => {
  if (cutEnds(fields.draft.now()) !== sent) return;
  fields.draft.set('');
  fields.folder.set('');
  fields.isInFolder.set(false);
  fields.repo.set(repoChoice.none);
  fields.branch.set('');
  fields.choice.set(byDefault);
  fields.under.set(null);
  fields.kept.forget();
};

const read = ({
  draft,
  folder,
  branch,
}: NewFields): Record<'text' | 'path' | 'branch', string> => ({
  text: cutEnds(draft.now()),
  path: folder.now().trim(),
  branch: branch.now().trim(),
});

export const newFields = { byDefault, make, empty, read };
