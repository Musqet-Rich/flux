import type { AgentSession } from '../agent/agent.ts';

// Longer than an agent takes that has to be killed.
const longest = 15_000;

// Ends the process, and tells whether it is gone for sure. Never rejects, and answers in any case,
// so that no session waits for ever.
export const hasEnded = async (session: AgentSession): Promise<boolean> => {
  const late = Promise.withResolvers<boolean>();
  const timer = setTimeout(() => {
    late.resolve(false);
  }, longest);
  const end = async (): Promise<boolean> => {
    await session.end();
    return true;
  };
  try {
    return await Promise.race([end(), late.promise]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
};
