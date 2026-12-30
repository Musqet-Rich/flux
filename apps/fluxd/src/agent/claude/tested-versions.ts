import type { TestedWith } from '@flux/protocol';

const parts = (version: string): readonly number[] => version.split('.').map(Number);

const isBefore = (one: string, other: string): boolean => {
  const others = parts(other);
  const differing = parts(one)
    .map((part, at) => part - (others[at] ?? 0))
    .find((difference) => difference !== 0);
  return differing !== undefined && differing < 0;
};

// The oldest and the newest Claude Code that the contract tests were run with. How to run them
// with another one is said in test/contract/claude.ts.
export const testedVersions = {
  oldest: '2.1.348',
  newest: '2.1.358',
  include: (version: string): boolean => testedVersions.standing(version).is === 'tested',
  // How this one stands to them.
  standing: (version: string): TestedWith => {
    const { oldest, newest } = testedVersions;
    if (isBefore(version, oldest)) return { oldest, newest, is: 'older' };
    return { oldest, newest, is: isBefore(newest, version) ? 'newer' : 'tested' };
  },
};
