import type { Agent, AgentFeatures } from '../agent.ts';
import { SessionRunningError } from '../session-running-error.ts';
import { checkPi } from './check-pi.ts';
import { piHistory } from './pi-history.ts';
import { type PiOptions, runPi } from './run-pi.ts';
import { testedVersions } from './tested-versions.ts';

// It asks for no permission. Which of its models can be shown a picture is not looked at yet, so it gets
// them as files.
const features: AgentFeatures = {
  steer: true,
  compact: true,
  permissionQuestions: false,
  isSilentOnRequests: true,
};

// The installed Pi, run directly.
export const piAgent = (given: Omit<PiOptions, 'signal'>): Agent => {
  const ending = new AbortController();
  const { signal } = ending;
  const options = { ...given, signal };
  // The sessions whose process is not gone yet.
  const running = new Set<string>();
  // Of the program that was checked last. None starts that was not.
  let version: string | undefined;

  return {
    features,
    check: async (env) => {
      const found = await checkPi({
        ...options,
        env,
        start: (start, histories) => runPi(start, { ...options, histories }),
        withinMs: options.readyWithinMs ?? 30_000,
      });
      version = found.usable ? found.version : undefined;
      return found;
    },
    testedWith: testedVersions.standing,
    close: () => {
      ending.abort();
    },
    // Whatever the person has set up in Pi, which is not looked at. Pi names a provider and an address,
    // and neither says who pays.
    signIn: () => Promise.resolve({ pays: 'unknown', isItsOwn: true, others: [] }),
    start: async (start) => {
      const id = start.session;
      if (running.has(id)) throw new SessionRunningError(id);
      running.add(id);
      try {
        const session = await runPi(start, { ...options, version });
        void session.gone.then(() => running.delete(id));
        return session;
      } catch (error) {
        running.delete(id);
        throw error;
      }
    },
    history: (place) => piHistory(options.histories, place),
    // Pi never clears up old ones.
    renewHistory: () => Promise.resolve(),
  };
};
