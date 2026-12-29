import { pairingLink, settings } from '@flux/protocol';

import type { LogStore } from './log/log-store.ts';
import { StartError } from './start-error.ts';

// Flux's own, for release candidates. 3.0.0 has https://fluxagent.me (2-messages-versions, 3.5).
const ours = 'https://rc.fluxagent.me';

// The longest address that `box.info` can hold.
const longest = 2048;

// As a link has it: scheme, host and port. A key and a secret of zeros, only to ask whether a link
// may name it. An address in another script gets longer than it was given.
const asInLink = (address: string): string | undefined => {
  const key = 'A'.repeat(43);
  const relay = address.replace(/\/$/u, '');
  const read = pairingLink.read(pairingLink.write({ relay, key, secret: 'A'.repeat(22) }))?.relay;
  return read === undefined || read.length > longest ? undefined : read;
};

const givenIn = (env: NodeJS.ProcessEnv): string | undefined => {
  const given = env['FLUXD_RELAY'];
  if (given === undefined || given === '') return undefined;
  const relay = asInLink(given);
  if (relay !== undefined) return relay;
  throw new StartError(
    'FLUXD_RELAY is no address of a relay. It is like https://relay.example.com, and may begin with http:// only on this machine.',
  );
};

// Where this box can be reached: as the setting `relays` says. Without one it is FLUXD_RELAY, for a
// first box that has no app yet with which to set it, and then Flux's own. Ask each time, as the
// setting may change.
export const relays = (
  store: Pick<LogStore, 'values'>,
  env: NodeJS.ProcessEnv,
): (() => readonly string[]) => {
  const unset = givenIn(env) ?? ours;
  return () => {
    const set = store.values('setting').find(({ body }) => body.name === 'relays')?.body.value;
    const addresses = settings.resolve('relays', set, 'full') ?? [];
    const usable = addresses.flatMap((address) => asInLink(address) ?? []);
    return usable.length > 0 ? usable : [unset];
  };
};
