import { runHere } from '../src/run-here.ts';
import { handUpdate } from './hand-update.ts';

// Run as a program of its own by `run-here.test.ts`: fluxd as its service has it, whose update has it end
// while a step never does. What takes a minute takes a moment here.
const { setTimeout: later } = globalThis;
Object.assign(globalThis, {
  setTimeout: (act: () => void, time: number) => later(act, time === 60_000 ? 300 : time),
});
// Or it would end by itself, as nothing is left to do.
process.stdin.resume();
await runHere({
  warn: () => {},
  fault: (error) => {
    console.error(error);
  },
  isService: true,
  update: ({ restart }) => ({
    ...handUpdate().here,
    restart,
    find: () => {
      restart();
      return new Promise(() => {});
    },
  }),
});
