import type { TestContext } from 'node:test';

import type { MadeUpBox } from '../made-up-box.ts';
import { runningService } from '../running-service.ts';
import type { LeftProgram } from './left-program.ts';
import { loadV2 } from './load-v2.ts';
import type { V2Service } from './v2-as-service.ts';
import { v2AsService } from './v2-as-service.ts';
import { workOfV2 } from './work-of-v2.ts';

export interface SessionsOfV2 extends V2Service {
  // Has a new session leave a program behind.
  readonly leavesOne: () => Promise<LeftProgram>;
  // Lets the turn end that has gone on from the beginning.
  readonly finishesTurn: () => Promise<void>;
}

// V2 as a service, with a session that is in the middle of a turn.
export const sessionsOfV2 = async (
  t: TestContext,
  box: MadeUpBox,
  repo: string,
): Promise<SessionsOfV2> => {
  const v2 = await v2AsService(t, box, await loadV2(box.folder));
  const { work } = workOfV2(t, repo);
  const { ask, hears } = v2.device();
  const { session } = await work(v2, 'v2/goes-on');
  await ask('agent.send', { session, text: 'a longer one' });
  await runningService.until('the second turn of V2 runs', async () => {
    const all = (await ask('sessions.list', {})) as { session: string; state: string }[];
    return all.find((one) => one.session === session)?.state === 'running' ? true : null;
  });
  return {
    ...v2,
    leavesOne: async () => (await work(v2, 'v2/leaves-one')).left,
    finishesTurn: async () => {
      await ask('agent.send', { session, text: 'go on' });
      // The first one had ended before.
      await hears(session, 'turn.ended', 2);
    },
  };
};
