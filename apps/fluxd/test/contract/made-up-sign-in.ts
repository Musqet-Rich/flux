import type { AgreedSignIn } from '../../src/agent/agent.ts';
import { describeAddress } from '../../src/agent/claude/describe-address.ts';
import { boxOf } from '../fake-program.ts';

const box = boxOf();
const from = 'environment';
const address = { kind: 'address', name: 'ANTHROPIC_BASE_URL', from } as const;

// What the scenarios sign in with, on a box that has no managed settings.
export const madeUpSignIn = {
  box,
  // `key`: the name of the variable it is in.
  agreedTo: (key: string, server: string): AgreedSignIn => ({
    pays: { kind: 'key', name: key, from },
    beside: [{ ...address, ...describeAddress(server, box.key) }],
  }),
};
