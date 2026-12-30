import type { Repo } from '@flux/protocol';
import { branchName, repoName } from '@flux/protocol';
import { isAbsolute } from 'node:path';

import type { ToolAnswer } from '../agent/agent.ts';
import { NoBranchError } from '../repos/no-branch-error.ts';
import { whyNoWorktree } from '../repos/why-no-worktree.ts';
import { afterTurn } from './after-turn.ts';
import type { FluxTool, ToolPlace } from './flux-tool.ts';
import { leftovers } from './leftovers.ts';

const refuse = (text: string): ToolAnswer => ({ text, failed: true });

const noRepo =
  'The repo could not be read. Give the address of its remote, as "git remote get-url origin" says it, or a name such as example.com/team/web. If it has no remote, give its full folder on this box.';
const noBranch =
  'The branch could not be read. Give its name alone, or leave it out for a new one.';

const notYours =
  'Only the main agent can ask for this, as the whole session goes there. Tell it that it has to ask by itself.';

// An address can have a password in it, and only the name goes on from here.
const repoOf = (box: string, given: unknown): Repo | undefined => {
  if (typeof given !== 'string') return undefined;
  const text = given.trim();
  if (isAbsolute(text)) {
    return text.length > 4096 ? undefined : { box, folder: text, remote: null };
  }
  // A name is one without its beginning, and may be that of a page of the repo.
  const address = repoName.read(repoName.isName(text) ? `https://${text}` : text);
  const remote = address && repoName.write(address);
  return remote === undefined ? undefined : { remote, box: null, folder: null };
};

// By the same rule as one that an app names. An address in this field gets nowhere.
const isBranch = (branch: unknown): branch is string | null | undefined =>
  (branch ?? null) === null || branchName.isName(branch);

const whyNot = ({ log }: ToolPlace): string | undefined => {
  const { background, branch } = log.state() ?? {};
  if (log.needsWorktree()) {
    return 'You have asked for a worktree already. End your turn now, and you will continue in it.';
  }
  if ((branch ?? null) !== null) {
    return 'This session has a worktree already, and it can have only one. Work in that one.';
  }
  if (background && background.length > 0) {
    const titles = background.map(({ title }) => title).join(', ');
    return `Something that you started still runs in the background, and would be lost: ${titles}. Wait for it or stop it, then ask again.`;
  }
  return undefined;
};

// Asked before anything is written: a session whose worktree cannot be made stands still.
const whyNotThere = async (
  { log, check }: ToolPlace,
  repo: Repo,
  branch: string | undefined,
): Promise<string | undefined> => {
  try {
    await check({ repo, branch, mark: leftovers.environment(log.session) });
    return undefined;
  } catch (error) {
    const next =
      error instanceof NoBranchError
        ? 'Leave the branch out to get a new one from the default branch.'
        : 'Check the repo that you named, or tell the person why you have no worktree.';
    return `${whyNoWorktree(error)} Nothing was done. ${next}`;
  }
};

const use: FluxTool['use'] = async (place, { repo: given, branch }) => {
  const { box, log, write, isSubagent } = place;
  if (isSubagent) return refuse(notYours);
  const why = whyNot(place);
  if (why !== undefined) return refuse(why);
  const repo = repoOf(box, given);
  if (!repo) return refuse(noRepo);
  if (!isBranch(branch)) return refuse(noBranch);
  // Another call may have come first by then.
  const whyLater = (await whyNotThere(place, repo, branch ?? undefined)) ?? whyNot(place);
  if (whyLater !== undefined) return refuse(whyLater);
  const worktree = { repo, branch: branch ?? null };
  write([log.change({ afterTurn: afterTurn(log.state(), { worktree }) })]);
  return {
    text: 'Flux makes the worktree once your turn is over. End your turn now, and leave nothing running. You will continue there with all that you know, and a message tells you the folder and the branch.',
    failed: false,
  };
};

// Gives a session that has none a worktree of its own, after the turn that asks (4-session-life, 3.5).
export const worktreeTool: FluxTool = {
  name: 'flux_worktree',
  about: () =>
    'Get a git worktree for this session: a folder and a branch of its own, with the code as the remote has it now. Use it before you change code in a repo, so that you are not in the way of others. The repo is cloned first if this box lacks it. It is made after your turn, and you continue there. A session can have one.',
  input: {
    type: 'object',
    properties: {
      repo: {
        type: 'string',
        description:
          'The address of its remote, or a name such as example.com/team/web. The full folder on this box if it has no remote.',
      },
      branch: {
        type: 'string',
        description: 'A branch that is there already. Leave it out for a new one from the default.',
      },
    },
    required: ['repo'],
    additionalProperties: false,
  },
  use,
};
