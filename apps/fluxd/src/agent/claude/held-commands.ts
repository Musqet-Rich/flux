import type { PersonsOwn } from './persons-own.ts';
import { signInSettings } from './sign-in-settings.ts';

const commands = [...signInSettings.helpers, ...signInSettings.cloud];

// The settings that name a command, each held empty unless it was agreed to and so left `free`.
// The one for a proxy goes with the person's own proxy, and so stays theirs.
export const heldCommands = (
  free: ReadonlySet<string>,
  own: PersonsOwn['setting'],
): Readonly<Record<string, string>> =>
  Object.fromEntries(
    commands
      .filter((name) => !free.has(name))
      .map((name) => [name, name === 'proxyAuthHelper' ? (own(name) ?? '') : '']),
  );
