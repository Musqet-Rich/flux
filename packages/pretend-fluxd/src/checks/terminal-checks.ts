import type { Requests } from '@flux/protocol';

import type { CheckApp } from './check-app.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

const section = '2-messages-versions, 2.4';

type Said = Requests['terminal.read']['result'];

// Asks from where it is, until the command is over.
const whole = async (app: CheckApp, id: string, had = ''): Promise<Said> => {
  const [said] = await app.ask('terminal.read', { id, from: had.length });
  must(said !== undefined, 'a reading is answered');
  const text = had + said.text;
  return said.end ? { text, end: said.end } : whole(app, id, text);
};

export const terminalChecks: readonly SharedCheck[] = [
  sharedCheck(
    { section, name: 'a command runs once, and what it says can be read again after a break' },
    async ({ connect }) => {
      const app = await connect();
      const run = { id: crypto.randomUUID(), command: 'echo some words' };
      const [where] = await app.ask('terminal.where', {});
      must(where !== undefined, 'the box says where a command would run');
      await app.ask('terminal.run', run);
      const { text, end } = await whole(app, run.id);
      must(text === 'some words\n', 'what a command says is read whole');
      must(end?.code === 0 && end.why === undefined, 'it says how it ended');
      app.close();
      const later = await connect();
      await later.ask('terminal.run', run);
      must((await whole(later, run.id)).text === text, 'it is not run again, and still known');
    },
  ),

  sharedCheck(
    { section, name: 'one command at a time at a place, and it can be stopped' },
    async ({ connect }) => {
      const app = await connect();
      const [id, next] = [crypto.randomUUID(), crypto.randomUUID()];
      await app.ask('terminal.run', { id, command: 'sleep 1000' });
      const { code } = await app.refusal('terminal.run', { id: next, command: 'echo no' });
      must(code === 'busy', 'a second one is refused while the first runs');
      await app.ask('terminal.stop', { id });
      must((await whole(app, id)).end?.why === 'stopped', 'it says that it was stopped');
      await app.ask('terminal.run', { id: next, command: 'echo yes' });
      must((await whole(app, next)).text === 'yes\n', 'then the next one runs');
    },
  ),

  sharedCheck(
    { section, name: 'a command that is not known, and a session that is not, are not found' },
    async ({ connect, bench }) => {
      const app = await connect();
      const id = crypto.randomUUID();
      const session = `${bench.box}-nobody`;
      const refusals = await Promise.all([
        app.refusal('terminal.read', { id, from: 0 }),
        app.refusal('terminal.stop', { id }),
        app.refusal('terminal.where', { session }),
        app.refusal('terminal.run', { id, session, command: 'echo no' }),
      ]);
      must(
        refusals.every(({ code }) => code === 'not_found'),
        'each is refused as not found',
      );
    },
  ),
];
