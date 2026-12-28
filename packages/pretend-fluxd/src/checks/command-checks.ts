import { commands } from '@flux/protocol';

import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

const section = '2-messages-versions, 2.5';

export const commandChecks: readonly SharedCheck[] = [
  sharedCheck(
    { section, name: 'a command is written with who asked, as the box knows it' },
    async ({ bench, connect }) => {
      const app = await connect();
      const by = `app:${'x'.repeat(22)}`;
      const args = { agent: bench.agent, title: 'Whose', message: { text: 'Hello' } };
      const id = await app.command(bench.box, 'session.open', args, { by });
      const written = await app.wait('the command, live', () =>
        app.bodies('command').find((one) => one.id === id),
      );
      must(written.by.startsWith('app:') && written.by !== by, 'the box fills in who it is by');
      const { state, answer } = await app.result(id);
      must(state === 'done', 'it is done');
      must(commands.isAnswer('session.open', answer), 'the answer names the new session');
      must((await app.row(answer.session)).title === 'Whose', 'and that session is there');
    },
  ),

  sharedCheck(
    {
      section: '2-messages-versions, 3.2',
      name: 'a command sent twice is done once, and its result comes again',
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const args = { agent: bench.agent, title: 'Only one', message: { text: 'Hello' } };
      const until = Date.now() + 60_000;
      const order = { id: crypto.randomUUID(), to: bench.box, name: 'session.open', args, until };
      await app.ask('command.send', order);
      const first = await app.result(order.id);
      // An app that was away when the result came learns of it by sending the command again.
      const later = await connect();
      await later.ask('command.send', order);
      const again = await later.result(order.id);
      must(JSON.stringify(again) === JSON.stringify(first), 'the result is the same one');
      const since = await app.rows();
      const id = commands.isAnswer('session.open', first.answer) ? first.answer.session : '';
      const same = since.filter(({ title, active }) => title === 'Only one' && active >= 0);
      const opened = app.bodies('session.created').filter(({ title }) => title === 'Only one');
      must(
        same.some(({ session }) => session === id),
        'the session it opened is there',
      );
      must(opened.length === 1, 'there is no second one');
    },
  ),

  sharedCheck(
    {
      section: '2-messages-versions, 2.6',
      name: 'a command that needs what the box lacks is refused as unsupported',
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const args = { agent: bench.agent, title: 'Glowing', message: { text: 'Hello' } };
      const needs = { needs: ['a-feature-nobody-has'] };
      const lacking = await app.result(await app.command(bench.box, 'session.open', args, needs));
      must(lacking.state === 'refused' && lacking.code === 'unsupported', 'a need is looked at');
      const strange = await app.result(await app.command(bench.box, 'box.sing', {}));
      must(strange.state === 'refused' && strange.code === 'unsupported', 'so is the name');
      const opened = app.bodies('session.created').some(({ title }) => title === 'Glowing');
      must(!opened, 'nothing was changed');
    },
  ),

  sharedCheck(
    { section, name: 'a command that is too late is refused as expired' },
    async ({ bench, connect }) => {
      const app = await connect();
      const args = { agent: bench.agent, title: 'Late', message: { text: 'Hello' } };
      const until = { until: Date.now() - 60_000 };
      const { state, code } = await app.result(
        await app.command(bench.box, 'session.open', args, until),
      );
      must(state === 'refused' && code === 'expired', 'it is not started any more');
    },
  ),

  sharedCheck(
    { section, name: 'a cancel that comes too late says so and changes nothing' },
    async ({ bench, connect }) => {
      const app = await connect();
      const args = { agent: bench.agent, title: 'Stays', message: { text: 'Hello' } };
      const command = await app.done(bench.box, 'session.open', args);
      const { answer } = await app.result(await app.command(bench.box, 'cancel', { command }));
      must(commands.isAnswer('cancel', answer) && !answer.inTime, 'it says that it was too late');
      const results = app.bodies('command.result').filter(({ id }) => id === command);
      must(results.length === 1, 'the result of the other stands');
    },
  ),
];
