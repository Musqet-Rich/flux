import { memoryUsage } from 'node:process';

// Loaded into a program before it starts, with `--expose-gc`. Whenever it is sent a message it answers
// with the bytes it really holds: what is left after a collection, and not what the system has given it,
// which goes up and down with how busy the machine is.
process.on('message', () => {
  if (!globalThis.gc) throw new TypeError('it was started without --expose-gc');
  globalThis.gc();
  // What buffers hold is in `external`.
  const { heapUsed, external } = memoryUsage();
  process.send?.(heapUsed + external);
});
