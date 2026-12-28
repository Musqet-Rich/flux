import type { PersonsOwn } from './persons-own.ts';
import { signInNames } from './sign-in-names.ts';
import { signInSettings } from './sign-in-settings.ts';

// These would beat, or turn off, the size Flux compacts at.
const compacting = ['CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'DISABLE_AUTO_COMPACT', 'DISABLE_COMPACT'];

// Held empty, these break the `aws` program for whatever the agent runs.
const brokenByEmpty = new Set([
  'AWS_CONFIG_FILE',
  'AWS_CONTAINER_CREDENTIALS_FULL_URI',
  'AWS_CONTAINER_CREDENTIALS_RELATIVE_URI',
  'AWS_PROFILE',
  'AWS_SHARED_CREDENTIALS_FILE',
]);

const isSetting = new Set<string>(Object.values(signInSettings).flat());

const otherSpelling = (name: string): string =>
  name === name.toLowerCase() ? name.toUpperCase() : name.toLowerCase();

const { folder: folders, proxy: proxies, trust, cloudLogin, ...asked } = signInNames;

export interface ToHold {
  // The names that were found, which may be on no list.
  readonly found: readonly string[];
  // Whether a cloud's switch was found, agreed to or not.
  readonly hasCloud: boolean;
  // What was agreed to of addresses and proxies.
  readonly routes: ReadonlyMap<string, string>;
  readonly accountFolder: string | undefined;
  readonly ownValue: PersonsOwn['variable'];
}

// The value each name is held at, as if nothing but addresses and proxies was agreed to.
export const heldValues = (toHold: ToHold): Record<string, string> => {
  const { found, hasCloud, routes, accountFolder, ownValue } = toHold;
  const held: Record<string, string> = {};
  const variables = found.filter((name) => !isSetting.has(name));
  for (const name of [...Object.values(asked).flat(), ...compacting, ...variables]) held[name] = '';
  for (const [name, value] of routes) held[name] = value;
  for (const name of folders) held[name] = accountFolder ?? '';
  for (const name of trust) held[name] = ownValue(name) ?? '';
  for (const name of hasCloud ? cloudLogin : []) {
    const own = ownValue(name);
    if (own !== undefined || !brokenByEmpty.has(name)) held[name] = own ?? '';
  }
  // Either spelling of a proxy works, so one the person did not set must not differ from the
  // one they did: held empty, it would turn their proxy off.
  for (const name of proxies) {
    const other = otherSpelling(name);
    held[name] = routes.get(name) ?? routes.get(other) ?? ownValue(name) ?? ownValue(other) ?? '';
  }
  return held;
};
