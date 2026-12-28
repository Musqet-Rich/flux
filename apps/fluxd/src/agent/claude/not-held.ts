import type { PayingSignIn, RoutingSignIn } from '../agent.ts';
import { signInNames } from './sign-in-names.ts';

type One = PayingSignIn | RoutingSignIn;

const folders = new Set<string>(signInNames.folder);

const hashOf = (one: One): string | undefined => ('hash' in one ? one.hash : undefined);

// A yes is to one name in one place, and to an address as it was then. Without a file the place
// is the environment.
const isSame = (one: One, other: One): boolean =>
  one.name === other.name && one.file === other.file && hashOf(one) === hashOf(other);

// The names that nobody agreed to, and that Claude would use all the same: those in managed
// settings, which outrank all that Flux passes, and one that is left `free` because it was agreed
// to in another place. In the environment it is simply left out. Another account folder cannot
// even be agreed to: the session's history would be lost in it.
export const notHeld = (
  found: readonly One[],
  yes: readonly One[],
  free: ReadonlySet<string>,
): readonly string[] =>
  found
    .filter(({ from, name }) => from === 'managed' || (from !== 'environment' && free.has(name)))
    .filter((one) => folders.has(one.name) || !yes.some((other) => isSame(one, other)))
    .map(({ name }) => name);
