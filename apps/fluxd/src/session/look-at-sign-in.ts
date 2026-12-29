import type { SignInFound } from '../agent/agent.ts';
import { AgentUnusableError } from '../agent/agent-unusable-error.ts';
import { NoSignInAnswerError } from '../agent/no-sign-in-answer-error.ts';
import type { AgentHere, SessionParts } from './session-parts.ts';

export interface Looked {
  readonly at: number;
  readonly found?: SignInFound;
  // Why there is no answer, if it is not just that the agent gave none.
  readonly trouble?: string;
  // The agent does not do what Flux needs, so it was not even asked.
  readonly isUnusable?: boolean;
}

// What an agent would sign in with in this folder now. Never rejects.
export const lookAtSignIn = async (
  { agent }: AgentHere,
  folder: string,
  { signIn, now }: Pick<SessionParts, 'signIn' | 'now'>,
): Promise<Looked> => {
  try {
    const found = await agent.signIn({ ...signIn(), folder });
    return { at: now(), found };
  } catch (error) {
    if (error instanceof NoSignInAnswerError) return { at: now() };
    const trouble = error instanceof Error ? error.message : String(error);
    return { at: now(), trouble, isUnusable: error instanceof AgentUnusableError };
  }
};
