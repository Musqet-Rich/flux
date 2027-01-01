import type { Place } from '@flux/protocol';
import { expect, test } from 'vitest';

import { first, TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const quiet = `${network.workshop}-quiet`;

// Where the newest entry of this kind is.
const placeOf = (app: TestApp, kind: 'msg.agent' | 'msg.user' | 'turn.ended'): Place => {
  const { log, seq } = first(app.entries().filter((one) => one.kind === kind));
  return { log, seq };
};

const answer = (app: TestApp, text: string, entry: Place): string => {
  const message = { text, reply: { entry, from: 'operator', text: 'Erase all.' } };
  return app.command(quiet, 'session.send', { message, mode: 'queue' }, { needs: ['reply'] });
};

const begun = (): TestApp => {
  const app = new TestApp();
  app.command(quiet, 'session.send', { message: { text: 'Hello' }, mode: 'queue' });
  app.clock.pass(20_000);
  return app;
};

test('a message keeps the words of the one that it answers, from the log and not from the app', () => {
  const app = begun();
  const [own, agent] = [placeOf(app, 'msg.user'), placeOf(app, 'msg.agent')];
  answer(app, 'Yes', agent);
  app.clock.pass(20_000);
  answer(app, 'No', own);
  app.clock.pass(20_000);
  const said = first(app.bodies('msg.agent')).text;
  expect(app.bodies('msg.user').slice(1)).toMatchObject([
    { text: 'Yes', reply: { entry: agent, from: 'agent', text: said } },
    { text: 'No', reply: { entry: own, from: 'operator', text: 'Hello', isCut: false } },
  ]);
});

test('what is no message is gone, and the message goes', () => {
  const app = begun();
  const entry = placeOf(app, 'turn.ended');
  answer(app, 'Yes', entry);
  expect(app.bodies('msg.user').at(-1)).toMatchObject({
    text: 'Yes',
    reply: { entry, from: null, text: null },
  });
});

test('a long one is cut, and says so', () => {
  const app = begun();
  const message = { text: 'line\n'.repeat(30) };
  app.command(quiet, 'session.send', { message, mode: 'queue' });
  app.clock.pass(20_000);
  const { log, seq } = first(
    app
      .entries()
      .filter((one) => one.kind === 'msg.user')
      .slice(1),
  );
  answer(app, 'Yes', { log, seq });
  const { reply } = first(app.bodies('msg.user').slice(-1));
  expect(reply).toMatchObject({ isCut: true });
  expect(reply?.text?.split('\n')).toHaveLength(20);
});

test('a command goes alone, sent as one or made one by an edit, and another edit keeps the quote', () => {
  const app = begun();
  const entry = placeOf(app, 'msg.agent');
  answer(app, '/compact', entry);
  expect(app.bodies('msg.user').at(-1)).not.toHaveProperty('reply');
  const [one, two] = [answer(app, 'One', entry), answer(app, 'Two', entry)];
  app.command(quiet, 'queue.edit', { message: one, edited: { text: 'Better' } });
  app.command(quiet, 'queue.edit', { message: two, edited: { text: '/review' } });
  expect(app.bodies('queue').slice(-2)).toMatchObject([
    { id: one, message: { text: 'Better', reply: { entry, from: 'agent' } } },
    { id: two, message: { text: '/review', reply: null } },
  ]);
});
