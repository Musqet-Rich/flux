import type { Frame } from '@flux/protocol';

const methods: ReadonlySet<string> = new Set(['command.send', 'value.set', 'pairing.open']);

// What gives a box work or changes something, or lets somebody in there. A box that was removed must
// not get it.
export const givesWork = (frame: Frame): boolean =>
  frame.type === 'req' && methods.has(frame.method);
