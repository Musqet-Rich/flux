import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const commit = '0000000000000000000000000000000000000001';

// A `gh` for this box that asks nobody, and says of the pull request that it is asked about: open,
// and its checks have passed.
export const madeUpGithub = async (folder: string): Promise<void> => {
  const test = { __typename: 'CheckRun', name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' };
  const pullRequest = {
    title: 'Made up',
    state: 'OPEN',
    headRefOid: commit,
    reviewDecision: null,
    mergeable: 'MERGEABLE',
    author: { login: 'somebody' },
    reviews: { nodes: [] },
    statusCheckRollup: {
      state: 'SUCCESS',
      commit: { oid: commit },
      contexts: { totalCount: 1, nodes: [test] },
    },
  };
  const answer = JSON.stringify({ data: { p0: { pullRequest } } });
  await writeFile(join(folder, 'programs', 'gh'), `#!/bin/sh\necho '${answer}'\n`, { mode: 0o755 });
};
