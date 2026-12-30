import type { Agent } from '../agent.ts';
import { SessionRunningError } from '../session-running-error.ts';
import { checkPi } from './check-pi.ts';
import { piHistory } from './pi-history.ts';
import { type PiOptions, runPi } from './run-pi.ts';
import { testedVersions } from './tested-versions.ts';

// The installed Pi, run directly.
export const piAgent = (given: Omit<PiOptions, 'signal'>): Agent => {
  const ending = new AbortController();
  const { signal } = ending;
  const options = { ...given, signal };
  // The sessions whose process is not gone yet.
  const running = new Set<string>();

  return {
    // It asks for no permission. Which of its models can be shown a picture is not looked at yet, so it
    // gets them as files.
    features: { steer: true, compact: true, permissionQuestions: false },
    check: (env) =>
      checkPi({
        program: options.program,
        privateFolder: options.privateFolder,
        env,
        start: (start, histories) => runPi(start, { ...options, histories }),
        withinMs: options.readyWithinMs ?? 30_000,
        log: options.log,
        signal,
      }),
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
        const session = await runPi(start, options);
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
