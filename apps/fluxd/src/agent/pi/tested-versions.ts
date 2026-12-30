import { testedRange } from '../tested-range.ts';

// The oldest and the newest Pi that the recordings were made with. How to make them with another one is
// said in test/contract/pi.ts.
export const testedVersions = testedRange('1.12.0', '1.12.0');
