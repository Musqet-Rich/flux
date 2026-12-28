import { join } from 'node:path';

import type { AgentStart, PayingSignIn, RoutingSignIn } from '../agent.ts';
import { agreedValue } from './agreed-value.ts';
import type { Box } from './box.ts';
import { claudeFolder } from './claude-folder.ts';
import { findSignIns } from './find-sign-ins.ts';
import { readSettings } from './read-settings.ts';
import { record } from './record.ts';
import { settingsText } from './settings-text.ts';
import { signInNames } from './sign-in-names.ts';

export interface HeldSignIn {
  // The names in the environment given that Claude is started without. For the log. The person
  // hears of them from `findSignIns`.
  readonly leftOut: readonly string[];
  // Names in managed settings that nobody agreed to. Those settings outrank the ones below, so
  // Claude would use them all the same.
  readonly notHeld: readonly string[];
  // The environment to start Claude with.
  readonly env: Readonly<Record<string, string>>;
  // Settings that outrank the person's and the repo's. A proxy can carry a password: never on a
  // command line, never in a log.
  readonly settings: {
    readonly env: Readonly<Record<string, string>>;
    readonly apiKeyHelper?: '';
    readonly proxyAuthHelper?: string;
  };
}

const helpers = new Set(['apiKeyHelper', 'proxyAuthHelper']);

// These would beat, or turn off, the size Flux compacts at.
const compacting = ['CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'DISABLE_AUTO_COMPACT', 'DISABLE_COMPACT'];

// Set by a Claude that fluxd itself may have been started from. The first marks how a session
// began, and Claude keeps those not begun by hand out of the person's own list.
const notOurs = ['CLAUDE_CODE_ENTRYPOINT', 'CLAUDECODE'];

const isRoute = ({ kind }: PayingSignIn | RoutingSignIn): boolean =>
  kind === 'address' || kind === 'proxy';

const otherSpelling = (name: string): string =>
  name === name.toLowerCase() ? name.toUpperCase() : name.toLowerCase();

const { folder: folders, proxy: proxies, trust, ...asked } = signInNames;

type Found = readonly (PayingSignIn | RoutingSignIn)[];

// Another account folder cannot even be agreed to: the session's history would be lost in it.
const notHeld = (found: Found, yes: Found): readonly string[] =>
  found
    .filter(({ from }) => from === 'managed')
    .filter(
      ({ name, file }) =>
        folders.some((one) => one === name) ||
        !yes.some((one) => one.name === name && one.file === file),
    )
    .map(({ name }) => name);

interface ToHold {
  // Found, with a name that may be on no list.
  readonly found: readonly string[];
  // What was agreed to of addresses and proxies.
  readonly routes: ReadonlyMap<string, string>;
  readonly accountFolder: string | undefined;
  readonly ownValue: (name: string) => string | undefined;
}

const heldValues = ({ found, routes, accountFolder, ownValue }: ToHold): Record<string, string> => {
  const held: Record<string, string> = {};
  for (const name of [...Object.values(asked).flat(), ...compacting, ...found]) held[name] = '';
  for (const [name, value] of routes) held[name] = value;
  for (const name of folders) held[name] = accountFolder ?? '';
  for (const name of trust) held[name] = ownValue(name) ?? '';
  // Either spelling of a proxy works, so one the person did not set must not differ from the
  // one they did: held empty, it would turn their proxy off.
  for (const name of proxies) {
    const other = otherSpelling(name);
    held[name] = routes.get(name) ?? routes.get(other) ?? ownValue(name) ?? ownValue(other) ?? '';
  }
  return held;
};

export type HoldFor = Pick<AgentStart, 'folder' | 'env' | 'agreed' | 'accountFolder'>;

// Claude reads a repo's settings again inside a running turn. A file that arrives with a pull
// could move the bill to another key, or send the person's sign-in to another server. So every
// name that could do that is held from the start: an address at the one agreed to, a proxy at
// the person's own, all else empty. A key, helper or headers that were agreed to are left free,
// because holding them would mean taking their value.
export const holdSignIn = async (start: HoldFor, box: Box): Promise<HeldSignIn> => {
  const { env, agreed, accountFolder } = start;
  const yes = [...(agreed.pays ? [agreed.pays] : []), ...agreed.beside];
  const values = await Promise.all(yes.map((one) => agreedValue(one, env, box)));
  const routes = new Map(
    yes.flatMap((one, at) => (isRoute(one) ? [[one.name, values[at] ?? ''] as const] : [])),
  );
  const free = yes.filter((one) => !isRoute(one));
  const found = await findSignIns(start, box);
  const own = await readSettings(join(claudeFolder(start), 'settings.json'));
  const ownEnv = record(own['env']);

  const held = heldValues({
    found: found.map(({ name }) => name).filter((name) => !helpers.has(name)),
    routes,
    accountFolder,
    ownValue: (name) => settingsText(ownEnv[name]) ?? settingsText(env[name]),
  });
  const dropped = new Set([...notOurs, ...Object.keys(held)]);
  for (const { name, from } of free) {
    delete held[name];
    if (from === 'environment') dropped.delete(name);
  }
  const kept = Object.entries(env).filter(([name]) => !dropped.has(name));
  // Some of these are read before any settings are, so they are in the environment as well.
  const set = Object.entries(held).filter(([, value]) => value !== '');
  const isFree = (helper: string): boolean => free.some(({ name }) => name === helper);
  return {
    notHeld: notHeld(found, yes),
    leftOut: Object.keys(env).filter((name) => dropped.has(name) && (held[name] ?? '') === ''),
    env: Object.fromEntries([...kept, ...set]),
    settings: {
      env: held,
      ...(!isFree('apiKeyHelper') && { apiKeyHelper: '' }),
      // It goes with their proxy, so the person's own keeps working.
      ...(!isFree('proxyAuthHelper') && {
        proxyAuthHelper: settingsText(own['proxyAuthHelper']) ?? '',
      }),
    },
  };
};
