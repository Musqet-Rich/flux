import type { AgentStart, RoutingSignIn, SettingPlace } from '../agent.ts';
import { SignInChangedError } from '../sign-in-changed-error.ts';
import { describeAddress } from './describe-address.ts';
import { readSettings } from './read-settings.ts';
import { record } from './record.ts';
import { signInNames } from './sign-in-names.ts';

export interface HeldSignIn {
  // The names in the environment given that Claude is started without. For the log.
  readonly leftOut: readonly string[];
  // The environment to start Claude with.
  readonly env: Readonly<Record<string, string>>;
  // Settings that outrank the person's and the repo's. A proxy can carry a password: never on a
  // command line, never in a log.
  readonly settings: {
    readonly env: Readonly<Record<string, string>>;
    readonly apiKeyHelper?: '';
  };
}

const helper = 'apiKeyHelper';

// These would beat, or turn off, the size Flux compacts at.
const compacting = ['CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'DISABLE_AUTO_COMPACT', 'DISABLE_COMPACT'];

// Set by a Claude that fluxd itself may have been started from. The first marks how a session
// began, and Claude keeps those not begun by hand out of the person's own list.
const notOurs = ['CLAUDE_CODE_ENTRYPOINT', 'CLAUDECODE'];

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

const valueAt = async (
  { name, from, file }: SettingPlace,
  env: AgentStart['env'],
): Promise<string> => {
  const settings = file === undefined ? {} : await readSettings(file);
  const inFile = name === helper ? settings[helper] : record(settings['env'])[name];
  const value = text(from === 'environment' ? env[name] : inFile);
  if (value === undefined) throw new SignInChangedError(name);
  return value;
};

const isRoute = (
  one: RoutingSignIn,
): one is Extract<RoutingSignIn, { kind: 'address' | 'proxy' }> => one.kind !== 'headers';

const agreedRoute = async (
  one: Extract<RoutingSignIn, { kind: 'address' | 'proxy' }>,
  env: AgentStart['env'],
  boxKey: Uint8Array,
): Promise<readonly [string, string]> => {
  const value = await valueAt(one, env);
  const { hash } = describeAddress(value, boxKey);
  if (hash === undefined || hash !== one.hash) throw new SignInChangedError(one.name);
  return [one.name, value];
};

const otherSpelling = (name: string): string =>
  name === name.toLowerCase() ? name.toUpperCase() : name.toLowerCase();

// Claude reads a repo's settings again inside a running turn. A file that arrives with a pull
// could move the bill to another key, or send the person's sign-in to another server. So every
// name that could do that is held from the start: an address at the one agreed to, a proxy at
// the person's own, all else empty. A key, helper or headers that were agreed to are left free,
// because holding them would mean taking their value.
export const holdSignIn = async (
  { env, agreed, accountFolder }: Pick<AgentStart, 'env' | 'agreed' | 'accountFolder'>,
  // `person` is the person's own settings file.
  { person, boxKey }: { readonly person: string; readonly boxKey: Uint8Array },
): Promise<HeldSignIn> => {
  const free = [
    ...(agreed.pays ? [agreed.pays] : []),
    ...agreed.beside.filter((one) => !isRoute(one)),
  ];
  // Gone means that something else would pay, unasked.
  await Promise.all(free.map((one) => valueAt(one, env)));
  const routes = new Map(
    await Promise.all(agreed.beside.filter(isRoute).map((one) => agreedRoute(one, env, boxKey))),
  );

  const own = record((await readSettings(person))['env']);
  const ownValue = (name: string): string | undefined => text(own[name]) ?? text(env[name]);

  const held: Record<string, string> = {};
  const { key, cloud, headers, address, folder, proxy, trust } = signInNames;
  for (const name of [...key, ...cloud, ...headers, ...compacting]) held[name] = '';
  for (const name of address) held[name] = routes.get(name) ?? '';
  for (const name of folder) held[name] = accountFolder ?? '';
  for (const name of trust) held[name] = ownValue(name) ?? '';
  // Either spelling of a proxy works, so one the person did not set must not differ from the
  // one they did: held empty, it would turn their proxy off.
  for (const name of proxy) {
    const other = otherSpelling(name);
    held[name] = routes.get(name) ?? routes.get(other) ?? ownValue(name) ?? ownValue(other) ?? '';
  }

  const dropped = new Set([...notOurs, ...Object.keys(held)]);
  for (const { name, from } of free) {
    delete held[name];
    if (from === 'environment') dropped.delete(name);
  }
  const kept = Object.entries(env).filter(([name]) => !dropped.has(name));
  // Some of these are read before any settings are, so they are in the environment as well.
  const set = Object.entries(held).filter(([, value]) => value !== '');
  return {
    leftOut: Object.keys(env).filter((name) => dropped.has(name) && (held[name] ?? '') === ''),
    env: Object.fromEntries([...kept, ...set]),
    settings: {
      env: held,
      ...(!free.some(({ name }) => name === helper) && { apiKeyHelper: '' }),
    },
  };
};
