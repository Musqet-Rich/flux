import type { AgentStart, PayingSignIn, RoutingSignIn } from '../agent.ts';
import { agreedValue } from './agreed-value.ts';
import type { Box } from './box.ts';
import { cloudKinds } from './cloud-kinds.ts';
import { findSignIns } from './find-sign-ins.ts';
import { heldCommands } from './held-commands.ts';
import { heldValues } from './held-values.ts';
import { notHeld } from './not-held.ts';
import { personsOwn } from './persons-own.ts';

export interface HeldSignIn {
  // The names in the environment given that Claude is started without. For the log. The person
  // hears of them from `findSignIns`.
  readonly leftOut: readonly string[];
  // See `notHeld`. With any of these Claude must not be started.
  readonly notHeld: readonly string[];
  // The environment to start Claude with.
  readonly env: Readonly<Record<string, string>>;
  // Settings that outrank the person's and the repo's. A proxy can carry a password: never on a
  // command line, never in a log.
  readonly settings: Readonly<Record<string, unknown>> & {
    readonly env: Readonly<Record<string, string>>;
  };
}

// Set by a Claude that fluxd itself may have been started from. The first marks how a session
// began, and Claude keeps those not begun by hand out of the person's own list.
const notOurs = ['CLAUDE_CODE_ENTRYPOINT', 'CLAUDECODE'];

const isRoute = ({ kind }: PayingSignIn | RoutingSignIn): boolean =>
  kind === 'address' || kind === 'proxy';

export type HoldFor = Pick<AgentStart, 'folder' | 'env' | 'agreed' | 'accountFolder'>;

// Claude reads a repo's settings again inside a running turn. A file that arrives with a pull
// could move the bill to another key, or send the person's sign-in to another server. So every
// name that could do that is held from the start: an address at the one agreed to, a proxy and
// the login of a cloud at the person's own, all else empty. A key, helper or headers that were
// agreed to are left free, because holding them would mean taking their value.
export const holdSignIn = async (start: HoldFor, box: Box): Promise<HeldSignIn> => {
  const { env, agreed, accountFolder } = start;
  const yes = [...(agreed.pays ? [agreed.pays] : []), ...agreed.beside];
  const values = await Promise.all(yes.map((one) => agreedValue(one, env, box)));
  const routes = new Map(
    yes.flatMap((one, at) => (isRoute(one) ? [[one.name, values[at] ?? ''] as const] : [])),
  );
  const leftFree = yes.filter((one) => !isRoute(one));
  const free = new Set(leftFree.map(({ name }) => name));
  const found = await findSignIns(start, box);
  const own = await personsOwn(start);

  const held = heldValues({
    found: found.map(({ name }) => name),
    hasCloud: found.some((one) => cloudKinds.mayTurnOn(one)),
    mayUseCloud: [...yes, ...found.filter(({ from }) => from === 'managed')].some((one) =>
      cloudKinds.mayTurnOn(one),
    ),
    routes,
    accountFolder,
    ownValue: own.variable,
  });
  const dropped = new Set([...notOurs, ...Object.keys(held)]);
  for (const { name, from } of leftFree) {
    delete held[name];
    if (from === 'environment') dropped.delete(name);
  }
  const kept = Object.entries(env).filter(([name]) => !dropped.has(name));
  // Some of these are read before any settings are, so they are in the environment as well.
  const set = Object.entries(held).filter(([, value]) => value !== '');
  return {
    notHeld: notHeld(found, yes, free),
    leftOut: Object.keys(env).filter((name) => dropped.has(name) && (held[name] ?? '') === ''),
    env: Object.fromEntries([...kept, ...set]),
    settings: { env: held, ...heldCommands(free, own.setting) },
  };
};
