import type { Agent, PicturesTaken } from '../agent.ts';
import { SessionRunningError } from '../session-running-error.ts';
import { checkClaude } from './check-claude.ts';
import { claudeHistory } from './claude-history.ts';
import { claudeLogIn } from './claude-log-in.ts';
import { claudeSignIn } from './claude-sign-in.ts';
import { compactMargin } from './compact-margin.ts';
import { type ClaudeOptions, runClaude } from './run-claude.ts';
import { testedVersions } from './tested-versions.ts';

// What Flux shows it, to stay within what the API takes, as documented (vision). A picture may have
// 5 MB as base64 on the strictest of the platforms that Claude Code can use, and 8000 pixels a side.
// With more than 20 pictures in a request, and all of the history counts, 3000 a side is what is safe
// on all of them. A request may have 128 MB at Anthropic, and less on some of the others.
const pictures: PicturesTaken = {
  kinds: ['png', 'jpeg', 'gif', 'webp'],
  bytes: 3_750_000,
  together: 10_000_000,
  side: 3000,
};

// The installed Claude Code, run directly.
export const claudeAgent = (given: Omit<ClaudeOptions, 'signal'>): Agent => {
  const ending = new AbortController();
  const { signal } = ending;
  const options = { margin: compactMargin(), ...given, signal };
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
    testedWith: testedVersions.standing,
    close: () => {
      ending.abort();
    },
    signIn: (place) =>
      claudeSignIn(place, { ...options, withinMs: options.readyWithinMs ?? 30_000 }),
    logIn: (place) => claudeLogIn(place, options),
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
