import type { Command } from '@flux/protocol';
import { commands } from '@flux/protocol';

// Whether an order is a message that is only to be known (6-director, 3.2).
export const isOnlyToKnow = ({ name, args }: Command): boolean =>
  name === 'session.send' && commands.understands(name, args) && args.onlyToKnow === true;
