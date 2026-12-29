import { settings } from '@flux/protocol';

import type { LogStore } from './log/log-store.ts';
import { relayAddress } from './relay-address.ts';
import { unsetRelay } from './unset-relay.ts';

// Where this box can be reached: as the setting `relays` says. Without one it is FLUXD_RELAY, for a
// first box that has no app yet with which to set it, and then Flux's own. Ask each time, as the
// setting may change.
export const relays = (
  store: Pick<LogStore, 'values'>,
  env: NodeJS.ProcessEnv,
): (() => readonly string[]) => {
  const unset = unsetRelay(env).address;
  // For a trial on one machine (scripts/start.ts): whatever is stored, it goes nowhere else.
  if (env['FLUXD_RELAY_ONLY'] === '1') return () => [unset];
  return () => {
    const set = store.values('setting').find(({ body }) => body.name === 'relays')?.body.value;
    const addresses = settings.resolve('relays', set, 'full') ?? [];
    const usable = addresses.flatMap((address) => relayAddress(address) ?? []);
    return usable.length > 0 ? usable : [unset];
  };
};
