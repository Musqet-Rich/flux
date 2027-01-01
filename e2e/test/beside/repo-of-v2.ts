import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

import type { MadeUpBox } from '../made-up-box.ts';
import { madeUpRepo } from '../made-up-repo.ts';
import { person } from './person.ts';

// A clone for V2 alone. As a service it has the home of the user, so also other settings of git than
// the made-up ones, which say where the made-up address leads. So the clone itself says it.
export const repoOfV2 = async (box: MadeUpBox): Promise<string> => {
  const { env, folder } = box;
  const { repo } = await person({ box, repo: await madeUpRepo(env, folder) });
  const remote = join(folder, 'remotes/team/web.git');
  execFileSync('git', ['-C', repo, 'remote', 'set-url', 'origin', remote], { env });
  return repo;
};
