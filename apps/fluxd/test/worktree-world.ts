import type { AgentStart } from '../src/agent/agent.ts';
import type { Step } from '../src/agent/script.ts';
import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import { byText } from './by-text.ts';
import type { HandRepos } from './hand-repos.ts';
import { handRepos } from './hand-repos.ts';
import { say } from './running-agent.ts';
import { runningBox } from './running-box.ts';
import type { BoxOptions, RunningBox } from './start-box.ts';

export interface WorktreeWorld extends HandRepos {
  readonly box: RunningBox;
  // What each agent was started with.
  readonly starts: AgentStart[];
  // Another fluxd in the same folder, with the same agent and what that remembers.
  readonly again: (options?: BoxOptions) => Promise<RunningBox>;
}

export const REPO = 'example.invalid/team/web';
// How the agent asks. The address has a password in it, as that of a remote can.
export const ask: Step = {
  do: 'call',
  tool: 'flux_worktree',
  input: { repo: `https://someone:hunter2@${REPO}.git` },
};

// A box whose worktrees the test makes, and an agent that does this when it reads "go". Whatever else
// it reads, it repeats.
export const worktreeWorld = async (
  go: readonly Step[],
  options: BoxOptions = {},
): Promise<WorktreeWorld> => {
  const hand = handRepos();
  const starts: AgentStart[] = [];
  const steps = byText({ go });
  const inner = scriptedAgent((messages) => [
    ...steps(messages),
    ...messages.filter(({ text }) => text !== 'go').map(({ text }) => say(`re: ${text}`)),
  ]);
  const agent = {
    ...inner,
    start: (start: AgentStart) => {
      starts.push(start);
      return inner.start(start);
    },
  };
  const box = await runningBox(agent, { repos: hand.repos, ...options });
  return {
    ...hand,
    box,
    starts,
    again: (more = {}) => runningBox(agent, { repos: hand.repos, in: box.folder, ...more }),
  };
};
