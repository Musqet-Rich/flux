import type { Agent, PicturesTaken } from '../agent.ts';
import { SessionRunningError } from '../session-running-error.ts';
import { checkClaude } from './check-claude.ts';
import { claudeHistory } from './claude-history.ts';
import { claudeSignIn } from './claude-sign-in.ts';
import { type ClaudeOptions, runClaude } from './run-claude.ts';

// What the API takes, as documented (vision). It limits a picture by its size as base64, and to 5 MB on
// the strictest of the platforms that Claude Code can use. The side is the limit of a request with
// more than 20 pictures, as all of the history counts. Together they stay well below the 32 MB that
// a request can have.
const pictures: PicturesTaken = {
  kinds: ['png', 'jpeg', 'gif', 'webp'],
  bytes: 3_750_000,
  together: 10_000_000,
  side: 2000,
};

// The installed Claude Code, run directly.
export const claudeAgent = (given: Omit<ClaudeOptions, 'signal'>): Agent => {
  const ending = new AbortController();
  const { signal } = ending;
  const options = { ...given, signal };
  // The sessions whose process is not gone yet.
  const running = new Set<string>();

  return {
    features: { steer: true, compact: true, permissionQuestions: true, pictures },
    check: (env) =>
      checkClaude({
        program: options.program,
        privateFolder: options.privateFolder,
        env,
        start: (start) => runClaude(start, options, true),
        withinMs: options.readyWithinMs ?? 30_000,
        log: options.log,
        signal,
      }),
    close: () => {
      ending.abort();
    },
    signIn: (place) =>
      claudeSignIn(place, { ...options, withinMs: options.readyWithinMs ?? 30_000 }),
    start: async (start) => {
      const id = start.session;
      if (running.has(id)) throw new SessionRunningError(id);
      running.add(id);
      try {
        const session = await runClaude(start, options);
        void session.gone.then(() => running.delete(id));
        return session;
      } catch (error) {
        running.delete(id);
        throw error;
      }
    },
    history: (place) => claudeHistory.read(place),
    renewHistory: claudeHistory.renew,
  };
};
