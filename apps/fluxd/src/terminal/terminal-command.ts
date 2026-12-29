import type { MemberType } from '@flux/protocol';
import { ids } from '@flux/protocol';

// What can be asked of the fluxd that runs, at the terminal of its machine.
export type TerminalCommand =
  | { type: 'pair'; member: MemberType }
  // All of them, or all about one.
  | { type: 'members'; id?: string }
  | { type: 'remove'; id: string };

const pairFor = new Map<string | undefined, MemberType>([
  [undefined, 'app'],
  ['app', 'app'],
  ['box', 'full'],
  ['limited', 'limited'],
]);

// Nothing if it is none.
export const terminalCommand = (args: readonly string[]): TerminalCommand | undefined => {
  const [name, second, third] = args;
  if (name === 'pair' && args.length <= 2) {
    const member = pairFor.get(second);
    return member === undefined ? undefined : { type: 'pair', member };
  }
  if (name !== 'members') return undefined;
  if (args.length === 1) return { type: 'members' };
  if (args.length === 2 && ids.isMember(second)) return { type: 'members', id: second };
  const isRemove = second === 'remove' && args.length === 3 && ids.isMember(third);
  return isRemove ? { type: 'remove', id: third } : undefined;
};
