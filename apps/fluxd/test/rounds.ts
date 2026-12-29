import { setImmediate as round } from 'node:timers/promises';

// Lets everything that waits only for its turn go on, so many times.
export const rounds = async (count = 20): Promise<void> => {
  if (count === 0) return;
  await round();
  await rounds(count - 1);
};
