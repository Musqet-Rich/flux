import type { TestedWith } from '@flux/protocol';

// Of one that is not finished, such as `2.1.350-beta.1`, only the numbers before that.
const parts = (version: string): readonly number[] =>
  (/^\d+(?:\.\d+)*/u.exec(version)?.[0] ?? '').split('.').map(Number);

const isBefore = (one: string, other: string): boolean => {
  const others = parts(other);
  const differing = parts(one)
    .map((part, at) => part - (others[at] ?? 0))
    .find((difference) => difference !== 0);
  return differing !== undefined && differing < 0;
};

export interface TestedRange {
  readonly oldest: string;
  readonly newest: string;
  readonly include: (version: string) => boolean;
  // How this one stands to them.
  readonly standing: (version: string) => TestedWith;
}

// The versions of an agent that Flux was tested with, from the oldest to the newest.
export const testedRange = (oldest: string, newest: string): TestedRange => {
  const standing = (version: string): TestedWith => {
    if (!/^\d/u.test(version)) return { oldest, newest, is: 'other' };
    if (isBefore(version, oldest)) return { oldest, newest, is: 'older' };
    if (isBefore(newest, version)) return { oldest, newest, is: 'newer' };
    // One that is not finished is not the one with its number.
    return { oldest, newest, is: /^\d+(?:\.\d+)*$/u.test(version) ? 'tested' : 'other' };
  };
  return { oldest, newest, include: (version) => standing(version).is === 'tested', standing };
};
