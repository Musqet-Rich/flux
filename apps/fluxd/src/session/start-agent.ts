import type { AgentSession, AgentStart, AgreedSignIn } from '../agent/agent.ts';
import { type ChosenModel, chosenModel } from './chosen-model.ts';
import { leftovers } from './leftovers.ts';
import type { SessionLog } from './session-log.ts';
import { sessionNames } from './session-names.ts';
import type { AgentHere, SessionParts } from './session-parts.ts';
import { settingOf } from './setting-of.ts';

export interface StartedAgent {
  readonly process: AgentSession;
  // It has no history of this session.
  readonly isNew: boolean;
  // Nothing was read in that history, as far as anybody can tell.
  readonly hasReadNothing: boolean;
  // What it was started with.
  readonly chosen: ChosenModel;
}

// Starts the agent of a session as the log says, and goes on with its history if it has one.
export const startAgent = async (
  parts: Pick<SessionParts, 'log' | 'reposFolder' | 'signIn'>,
  { agent, ownModel }: AgentHere,
  session: SessionLog,
  agreed: AgreedSignIn,
  hooks: Pick<AgentStart, 'onEvent' | 'tools'>,
): Promise<StartedAgent> => {
  const { log, reposFolder } = parts;
  const state = session.state();
  const signIn = parts.signIn();
  const chosen = chosenModel(log, session);
  const { model, effort } = chosen;
  const compactAt = settingOf(log, { sort: 'compact-at' });
  const place = { ...signIn, session: sessionNames.forAgent(session.session) };
  const history = await agent.history(place);
  const process = await agent.start({
    ...place,
    env: { ...place.env, ...leftovers.environment(session.session) },
    folder: state?.folder ?? reposFolder,
    resume: history !== undefined,
    model: model ?? ownModel,
    ...(effort !== null && { effort }),
    ...(compactAt !== null && { compactAt }),
    permission: 'allow-all',
    agreed,
    ...hooks,
  });
  return {
    process,
    isNew: history === undefined,
    chosen,
    hasReadNothing: !history || (history.read.size === 0 && !history.doubtful),
  };
};
