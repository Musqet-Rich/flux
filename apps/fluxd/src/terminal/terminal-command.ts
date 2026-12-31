import type { MemberType } from '@flux/protocol';
import { ids } from '@flux/protocol';

// What can be asked of the fluxd that runs, at the terminal of its machine.
export type TerminalCommand =
  | { type: 'pair'; member: MemberType }
  // All of them, or all about one.
  | { type: 'members'; id?: string }
  | { type: 'remove'; id: string }
  // Shows it. With `to` it is set to that, or cleared.
  | { type: 'relay'; to?: string | null }
  // `now`: without waiting for the turns that run.
  | { type: 'update'; now: boolean }
  // Which sessions are at work. Only `fluxd remove` asks it, so it is not among the commands that are shown.
  | { type: 'at-work' };

const pairFor = new Map<string | undefined, MemberType>([
  [undefined, 'app'],
  ['app', 'app'],
  ['box', 'full'],
  ['limited', 'limited'],
]);

const relayCommand = ([second, third, ...more]: readonly string[]): TerminalCommand | undefined => {
  if (more.length > 0) return undefined;
  if (second === undefined) return { type: 'relay' };
  if (second === 'clear' && third === undefined) return { type: 'relay', to: null };
  return second === 'set' && third !== undefined ? { type: 'relay', to: third } : undefined;
};

// Nothing if it is none.
export const terminalCommand = (args: readonly string[]): TerminalCommand | undefined => {
  const [name, second, third] = args;
  if (name === 'pair' && args.length <= 2) {
    const member = pairFor.get(second);
    return member === undefined ? undefined : { type: 'pair', member };
  }
  if (name === 'relay') return relayCommand(args.slice(1));
  if (name === 'update') {
    const isNow = second === '--now';
    return args.length === (isNow ? 2 : 1) ? { type: 'update', now: isNow } : undefined;
  }
  if (name === 'at-work' && args.length === 1) return { type: 'at-work' };
  if (name !== 'members') return undefined;
  if (args.length === 1) return { type: 'members' };
  if (args.length === 2 && ids.isMember(second)) return { type: 'members', id: second };
  const isRemove = second === 'remove' && args.length === 3 && ids.isMember(third);
  return isRemove ? { type: 'remove', id: third } : undefined;
};
