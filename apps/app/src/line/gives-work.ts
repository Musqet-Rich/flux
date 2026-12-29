import type { Frame } from '@flux/protocol';

// What gives a box work or changes something. A box that was removed must not get it.
export const givesWork = (frame: Frame): boolean =>
  frame.type === 'req' && (frame.method === 'command.send' || frame.method === 'value.set');
