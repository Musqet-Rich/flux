import type { SignInFound, SignInPlace } from '../agent.ts';
import { findSignIns } from './find-sign-ins.ts';
import { type AskSignInStatus, signInStatus } from './sign-in-status.ts';
import { whoPays } from './who-pays.ts';

export const claudeSignIn = async (
  place: SignInPlace,
  ask: AskSignInStatus,
): Promise<SignInFound> => {
  const [others, status] = await Promise.all([
    findSignIns(place, ask.box),
    signInStatus(place, ask),
  ]);
  const { account, isUnsure } = status;
  return {
    pays: whoPays(others, status),
    ...(account && { account }),
    ...(isUnsure && { isUnsure }),
    others,
  };
};
