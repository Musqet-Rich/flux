import { refuseSession } from '../service/refuse-session.ts';
import { StartError } from '../start-error.ts';
import type { ToRemove } from './to-remove.ts';

// Whoever types this has to be the person, and by their own name.
export const refuseWho = ({ env, uid }: Pick<ToRemove, 'env' | 'uid'>): void => {
  refuseSession(env);
  if (uid === 0) {
    throw new StartError('fluxd is of one user, and not of root. Type it without sudo.');
  }
};
