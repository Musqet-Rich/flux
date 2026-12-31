import { isIP } from 'node:net';

import { SettingError } from './setting-error.ts';

// The address to listen on. Unless it is set, only programs on this machine can reach the relay. A
// name is refused, since what it stands for may change, and with it who can reach the relay.
export const relayHost = (env: NodeJS.ProcessEnv): string => {
  const set = (env['FLUX3_RELAY_HOST'] ?? '').trim();
  if (set === '') return '127.0.0.1';
  if (isIP(set) === 0) throw new SettingError('FLUX3_RELAY_HOST', 'an IP address');
  return set;
};
