import type { Agent, AgentFeatures, SignInFound } from './agent.ts';
import { AgentGoneError } from './agent-gone-error.ts';
import { NoHistoryError } from './no-history-error.ts';
import { NoSignInAnswerError } from './no-sign-in-answer-error.ts';
import type { Script, ScriptedOptions } from './script.ts';
import type { ScriptedParts } from './scripted-parts.ts';
import { ScriptedSession } from './scripted-session.ts';
import { SessionRunningError } from './session-running-error.ts';

const ordinary: SignInFound = {
  pays: 'subscription',
  account: { pays: 'subscription', email: 'operator@example.invalid' },
  others: [],
};

// An agent that follows a script, for tests of everything above the agent layer. It keeps the
// promises of agent.ts in memory, histories included, so a crash and a resume can be tested.
export const scriptedAgent = (script: Script, options: ScriptedOptions = {}): Agent => {
  const features: AgentFeatures = {
    steer: true,
    compact: true,
    permissionQuestions: true,
    ...options.features,
  };
  const { offers = { models: [] } } = options;
  // With the size of each, as they outlive the process.
  const histories = new Map<string, Pick<ScriptedParts, 'read' | 'held'>>();
  const running = new Set<string>();
  return {
    features,
    check: () => Promise.resolve(options.check ?? { usable: true, version: '1.0.0', tested: true }),
    close: () => {},
    signIn: () => {
      const found = options.signIn ? options.signIn() : ordinary;
      return found === 'no answer'
        ? Promise.reject(new NoSignInAnswerError())
        : Promise.resolve(found);
    },
    start: (start) => {
      const { session: id, resume = false } = start;
      if (running.has(id)) return Promise.reject(new SessionRunningError(id));
      const known = histories.get(id);
      if (resume && !known) return Promise.reject(new NoHistoryError(id));
      // A real agent refuses to begin a session it already has.
      if (!resume && known) return Promise.reject(new AgentGoneError());
      const history = known ?? { read: new Set(), held: { size: 0 } };
      histories.set(id, history);
      running.add(id);
      const gone = (): void => {
        running.delete(id);
      };
      return Promise.resolve(
        new ScriptedSession({ ...history, id, script, features, offers, start, gone, options }),
      );
    },
    history: ({ session }) => {
      const read = histories.get(session)?.read;
      return Promise.resolve(read && { read: new Set(read), doubtful: false });
    },
    renewHistory: () => Promise.resolve(),
  };
};
