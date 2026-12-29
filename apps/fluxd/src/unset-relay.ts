import { relayAddress } from './relay-address.ts';
import { StartError } from './start-error.ts';

// Flux's own, for release candidates. 3.0.0 has https://fluxagent.me (2-messages-versions, 3.5).
const ours = 'https://rc.fluxagent.me';

export interface UnsetRelay {
  address: string;
  // As it is called in a sentence.
  name: 'its FLUXD_RELAY' | 'the one of Flux';
}

// Where this box goes while the setting `relays` names no relay.
export const unsetRelay = (env: NodeJS.ProcessEnv): UnsetRelay => {
  const given = env['FLUXD_RELAY'];
  if (given === undefined || given === '') return { address: ours, name: 'the one of Flux' };
  const address = relayAddress(given);
  if (address !== undefined) return { address, name: 'its FLUXD_RELAY' };
  throw new StartError(
    'FLUXD_RELAY is no address of a relay. It is like https://relay.example.com, and may begin with http:// only on this machine.',
  );
};
