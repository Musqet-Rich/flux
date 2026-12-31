import { leftovers } from '../session/leftovers.ts';
import { StartError } from '../start-error.ts';

// What a session starts is ended together with it, and has a PATH and variables of its own. And no agent
// is to take the box away from the person.
export const refuseSession = (env: NodeJS.ProcessEnv): void => {
  if (['FLUX_SESSION', leftovers.marker].every((name) => (env[name] ?? '') === '')) return;
  throw new StartError(
    'this is a session of an agent. Type this in a terminal window of your own.',
  );
};
