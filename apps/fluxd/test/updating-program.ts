import { runHere } from '../src/run-here.ts';
import { handUpdate } from './hand-update.ts';

// Run as a program of its own by `run-here.test.ts`: fluxd as its service has it, whose updates always work.
await runHere({
  warn: () => {},
  fault: (error) => {
    console.error(error);
  },
  isService: true,
  update: ({ restart }) => ({ ...handUpdate().here, restart }),
});
