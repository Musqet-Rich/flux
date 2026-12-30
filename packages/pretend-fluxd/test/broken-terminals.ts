// Boxes that each break one promise about the terminal. Not a test itself.
import { network } from '../src/network.ts';
import type { Broken } from './spoil.ts';
import { spoil } from './spoil.ts';

const { params, results } = spoil;

export const brokenTerminals: readonly Broken[] = [
  {
    check: 'a command runs once, and what it says can be read again after a break',
    toApp: (at) => (message) =>
      at === 0 ? message : results((result) => ({ ...result, text: '' }))()(message),
  },
  {
    check: 'one command at a time at a place, and it can be stopped',
    toBox: params('terminal.run', (run) => ({
      ...run,
      ...(run['command'] === 'echo no' && { session: `${network.harbour}-guide` }),
    })),
  },
  {
    check: 'a command that is not known, and a session that is not, are not found',
    toBox: params('terminal.where', () => ({})),
  },
];
