import { cutText } from '../cut-text.ts';

export interface FirstIgnored {
  readonly ignored: string[];
  readonly count: number;
}

const most = 20;
const inWords = 5;

// A name can hold anything but a slash and a zero byte.
const plain = (name: string): string => cutText(name.replaceAll(/\p{C}/gu, '?'), 300);

const first = (all: readonly string[]): FirstIgnored => ({
  ignored: all.slice(0, most).map((name) => plain(name)),
  count: all.length,
});

// Nothing if there are none.
const words = (all: readonly string[]): string => {
  if (all.length === 0) return '';
  const more = all.length > inWords ? ` and ${String(all.length - inWords)} more` : '';
  const names = all.slice(0, inWords).map((name) => plain(name));
  return ` What git ignores went with it: ${names.join(', ')}${more}.`;
};

// The files that git ignores and that go with a worktree, for people: the first few and how many.
export const ignoredFiles = { first, words };
