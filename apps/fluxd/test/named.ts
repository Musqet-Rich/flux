import type { Agent } from '../src/agent/agent.ts';

// The scripted agent does not say which organisation its account is of, as a real one does.
export const named = (agent: Agent): Agent => ({
  ...agent,
  signIn: async (place) => {
    const { account, ...found } = await agent.signIn(place);
    return { ...found, ...(account && { account: { organisation: 'org', ...account } }) };
  },
});
