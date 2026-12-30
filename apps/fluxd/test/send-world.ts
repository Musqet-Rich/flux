import type { SentFile } from '@flux/protocol';

import type { AgentTool, ToolAnswer } from '../src/agent/agent.ts';
import type { GivenFile } from '../src/files/copy-in.ts';
import type { Files } from '../src/files/open-files.ts';
import { noRepos } from './no-repos.ts';
import { never, say } from './running-agent.ts';
import type { BoxOptions, RunningBox } from './start-box.ts';
import { worktreeWorld } from './worktree-world.ts';

export interface SendWorld {
  readonly box: RunningBox;
  readonly session: string;
  // Of the folder and path that each was asked for.
  readonly taken: string[][];
  readonly send: (input: object, isSubagent?: boolean) => Promise<ToolAnswer | undefined>;
  readonly sent: () => SentFile[];
  readonly turn: () => string | undefined;
  readonly tools: () => readonly AgentTool[];
  readonly stop: () => void;
}

export const report: GivenFile = {
  name: 'report 2.md',
  path: 'report 2.md',
  size: 8,
  version: 'one',
  undo: () => Promise.resolve(),
};

// A turn whose agent may give the person files, by what `give` makes of each.
export const sendWorld = async (
  options: BoxOptions = {},
  give: Files['give'] = () => Promise.resolve(report),
): Promise<SendWorld> => {
  const taken: string[][] = [];
  const files: Files = {
    ...noRepos.files,
    give: (...asked) => {
      const [folder, path] = asked;
      taken.push([folder, path]);
      return give(...asked);
    },
  };
  const { box, starts } = await worktreeWorld([say('I begin.'), { do: 'wait', until: never }], {
    repos: { ...noRepos, files },
    ...options,
  });
  const { session } = box.open('go');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  return {
    box,
    session,
    taken,
    send: async (input, isSubagent = false) =>
      starts[0]?.tools?.call('flux_send_file', input, isSubagent),
    sent: () => box.bodies('msg.file', session),
    turn: () => box.state(session)?.turn?.id,
    tools: () => starts[0]?.tools?.list ?? [],
    stop: () => {
      const turn = box.state(session)?.turn?.id ?? '';
      box.command('session.stop', { turn }, { to: session });
    },
  };
};
