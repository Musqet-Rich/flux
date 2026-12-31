import type { PayingSignIn, RoutingSignIn } from '../agent.ts';
import { signInNames } from './sign-in-names.ts';

type One = Pick<PayingSignIn | RoutingSignIn, 'kind' | 'name' | 'from'>;

// The programs of an organisation that print more managed settings.
const policies = new Set(['policyHelper', 'policyHelpers']);
const always = new Set<string>(signInNames.address);

export const cloudKinds = {
  isPolicy: (name: string): boolean => policies.has(name),
  // Whether one of these may turn a cloud on. What such a program prints is not known.
  mayTurnOn: ({ kind, name }: One): boolean => kind === 'cloud' || policies.has(name),
  // One that counts only beside a cloud. One for each service, and one for all.
  isAddress: (name: string): boolean => name.startsWith('AWS_ENDPOINT_URL') && !always.has(name),
};
