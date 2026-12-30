import { type HandAgent, handAgent } from './hand-agent.ts';

// Takes PNG pictures, small ones.
export const pictureAgent = (): HandAgent => {
  const hand = handAgent();
  const taken = { kinds: ['png'], bytes: 5000, together: 5000, side: 100 };
  const features = { ...hand.agent.features, pictures: taken };
  return { ...hand, agent: { ...hand.agent, features } };
};
