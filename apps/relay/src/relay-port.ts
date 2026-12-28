import { V2PortError } from './v2-port-error.ts';

// The port to listen on; 0 takes any free one. An empty variable counts as unset; it would
// otherwise mean 0. V2's port is refused even when it is free, or V2's relay could not start
// again (ADR 0065). Anything that is no port at all is refused by `listen`.
export const relayPort = (env: NodeJS.ProcessEnv): number => {
  const set = env['FLUX3_RELAY_PORT'];
  if (set === undefined || set.trim() === '') return 8797;
  const port = Number(set);
  if (port === 8787) throw new V2PortError(port);
  return port;
};
