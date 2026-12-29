// How browsers give back what they are given to try. Not a test itself.
import type { Trial } from '../src/line/shelf.ts';
import { webkitFault } from './webkit-fault.ts';

export const trials: { gives: Trial; loses: Trial } = {
  gives: (value) => Promise.resolve(structuredClone(value)),
  // As WebKit does.
  loses: (value) => Promise.resolve(webkitFault(structuredClone(value))),
};
