import { join } from 'node:path';

import { agentsLeft } from '../src/agents-left.ts';
import { Details } from '../src/details/details.ts';
import { forgetDetails } from '../src/details/forget-details.ts';
import { deletedSession } from './deleted-session.ts';
import { handAgent } from './hand-agent.ts';
import { startBox } from './start-box.ts';

// A program that erases the sessions of the box in this folder that are due, and is killed at one of
// its steps: `erase-until-killed.ts <folder> <step>`. The last is `log`.
const [folder = '', step = ''] = process.argv.slice(2);

const killAt = (at: string): void => {
  if (at === step) process.kill(process.pid, 'SIGKILL');
};

const details = new Details(join(folder, 'details.db'), console.error);
const { eraseHistory } = agentsLeft(folder, { HOME: folder });
let erased = 0;
let time = deletedSession.due;
const box = startBox(handAgent().agent, folder, {
  now: () => time,
  forget: async (session, mayGo) => {
    details.forgetSome(session);
    killAt('some details');
    await forgetDetails(details, session, mayGo);
    killAt('details');
  },
  eraseHistory: async (id, mayGo) => {
    await eraseHistory(id, mayGo);
    erased += 1;
    killAt(erased === 1 ? 'one history' : 'histories');
  },
  around: (store) => ({
    ...store,
    erase: (session) => {
      const isErased = store.erase(session);
      killAt('log');
      return isErased;
    },
  }),
});
box.sessions.look();
// Nothing goes at the first look that finds it due.
time += 60 * 60 * 1000;
box.sessions.look();
