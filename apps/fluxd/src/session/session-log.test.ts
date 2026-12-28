import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { runningBox } from '../../test/running-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { sessionLog } from './session-log.ts';

test('the time a session entered its state moves only with that state', async () => {
  const box = await runningBox(scriptedAgent(() => []));
  const { session } = box.open('hello');
  await box.turns(session, 1);
  const log = sessionLog({ box: BOX, log: box.store, reads: box.reads, now: () => 5000 }, session);
  expect(log.change({ run: 'finished', why: null }).body).toEqual({ run: 'finished', why: null });
  expect(log.change({ run: 'needs_you' }).body).toEqual({ run: 'needs_you', since: 5000 });
});
