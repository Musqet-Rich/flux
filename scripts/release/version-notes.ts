import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BuildError } from '../build-error.ts';

// What `release-notes.ts` writes round them, and is looked for there again.
const ours = /^The relay:|install\.sh|guide\.md/mu;
// A comment or a fold without an end would hide all that comes after the text, and so would code.
const html = /<[!/?a-z]/iu;

const isCodeOpen = (text: string): boolean => {
  let open = '';
  for (const [, fence = '', rest = ''] of text.matchAll(/^ {0,3}(`{3,}|~{3,})(.*)$/gmu)) {
    if (open === '') open = fence;
    else if (fence.startsWith(open) && rest.trim() === '') open = '';
  }
  return open !== '';
};

const load = (file: string, version: string): string => {
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    throw new BuildError(
      `There are no notes for ${version}. Write them in scripts/release/notes/${version}.md first.`,
    );
  }
};

// The words that somebody wrote for this very version, for its release notes. A version without its own
// is refused, and so is one with those of another, so that no release goes out with old ones.
export const versionNotes = (root: string, version: string): string => {
  const text = load(join(root, 'scripts/release/notes', `${version}.md`), version);
  const refuse = (why: string): never => {
    throw new BuildError(`The notes in scripts/release/notes/${version}.md ${why}.`);
  };
  if (text === '') return refuse('are empty');
  const named: readonly string[] = text.match(/\d+\.\d+\.\d+-rc\.\d+/gu) ?? [];
  const other = named.find((one) => one !== version);
  if (other !== undefined) return refuse(`name another version, ${other}`);
  if (!named.includes(version)) return refuse('do not name their version');
  if (ours.test(text)) return refuse('have what the signing command writes');
  if (text.includes('\r')) return refuse('have line ends of Windows, which GitHub changes');
  if (html.test(text)) return refuse('have HTML, which can hide what comes after them');
  if (isCodeOpen(text))
    return refuse('have code without an end, which hides what comes after them');
  return text;
};
