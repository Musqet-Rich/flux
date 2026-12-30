import { testedRange } from '../tested-range.ts';

// The oldest and the newest Claude Code that the contract tests were run with. How to run them
// with another one is said in test/contract/claude.ts.
export const testedVersions = testedRange('2.1.348', '2.1.358');
