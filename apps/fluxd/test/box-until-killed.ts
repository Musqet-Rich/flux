import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { scriptedAgent } from '../src/agent/scripted-agent.ts';
import { openBox } from '../src/open-box.ts';
import { asksOfBox } from './asks-of-box.ts';
import { handUpdate, nextVersion } from './hand-update.ts';
import { runUpdating } from './run-updating.ts';

// Run as a program of its own by `killed-updates.test.ts`. It has a session in a turn that never ends, is
// updated, and is killed `before` or `after` this step. The switch writes the version to the file `switched`.
const [, , folder = '', version = '', when = '', which = ''] = process.argv;

const now = (): number => 1_800_000_000_000;
const hand = handUpdate();
for (const step of ['find', 'place', 'switch', 'restart'] as const) {
  hand.during[step] = () => {
    if (which === step && when === 'before') process.kill(process.pid, 'SIGKILL');
    if (step === 'switch') writeFileSync(join(folder, 'switched'), nextVersion);
    if (which === step) process.kill(process.pid, 'SIGKILL');
  };
}
const begun = Promise.withResolvers<void>();
const agent = scriptedAgent(() => {
  begun.resolve();
  return [{ do: 'wait', until: new Promise(() => {}) }];
});
const box = await openBox(folder, now);
const { set, open, update } = asksOfBox(box.id, () => box.log.store, now);
set('ask');
const updating = { here: hand.here, folder, version };
runUpdating({
  box,
  agent,
  now,
  fault: (error) => {
    throw error;
  },
  updating,
});
open('endless');
await begun.promise;
update({ now: true });
