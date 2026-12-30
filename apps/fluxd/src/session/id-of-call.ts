import { createHash } from 'node:crypto';

// A uuid that comes out the same for the same parts. Whatever is asked for under it is asked for once,
// however often the agent makes that call.
export const idOfCall = (...parts: readonly string[]): string => {
  const hex = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  // As one that is made up at random has it, since an agent may look at that.
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    `4${hex.slice(13, 16)}`,
    `8${hex.slice(17, 20)}`,
    hex.slice(20, 32),
  ].join('-');
};
