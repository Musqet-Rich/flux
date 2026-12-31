import { trialGithub, type TrialGithub } from './trial-github.ts';
import { trialPhone, type TrialPhone } from './trial-phone.ts';

export interface TrialOutside {
  readonly hub: TrialGithub;
  readonly phone: TrialPhone;
}

// What a box in a trial can reach, which goes on while fluxd is dead.
export const trialOutside = (parts: Parameters<typeof trialGithub>[0]): TrialOutside => ({
  hub: trialGithub(parts),
  phone: trialPhone(parts.now),
});
