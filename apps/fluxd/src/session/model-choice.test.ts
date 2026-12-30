// @full-writes
import { setImmediate as round } from 'node:timers/promises';
import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { choosyAgent, type ChoosyAgent } from '../../test/choosy-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { Step } from '../agent/script.ts';

const setting = (box: RunningBox, name: string, value: string | null): void => {
  box.store.append([{ kind: 'setting', body: { name, value } }]);
  box.sessions.look();
};
const notes = (box: RunningBox, session: string): string[] =>
  box.bodies('note', session).map(({ text }) => text);

const world = async (
  steps: Readonly<Record<string, readonly Step[]>> = {},
): Promise<ChoosyAgent & { box: RunningBox }> => {
  const choosy = choosyAgent(byText(steps));
  return { ...choosy, box: await runningBox(choosy.agent) };
};

test('a default that this box does not have stops nothing, and is said once', async () => {
  const { box, asked } = await world();
  setting(box, 'model/claude', 'huge');
  setting(box, 'effort/claude', 'max');
  const { session } = box.open('hello');
  await box.turns(session, 1);
  box.send(session, 'more');
  await box.turns(session, 2);
  // Before the first message, so no request goes out with what it lacks.
  expect(asked).toEqual(['start huge max', 'model large', 'effort null', 'send', 'send']);
  expect(notes(box, session)).toEqual([
    'The agent on this box does not have the model "huge", so this session runs on the agent\'s own.',
    'The model of this session does not have the effort "max", so it runs with its own.',
  ]);
  expect(box.state(session)?.run).toBe('finished');
});

test('one that does not say what it has gets what was chosen', async () => {
  const { agent, asked } = choosyAgent(() => [], { models: [] });
  const box = await runningBox(agent);
  const { session } = box.open('hello', { model: 'huge', effort: 'max' });
  await box.turns(session, 1);
  expect(asked).toEqual(['start huge max', 'send']);
  expect(notes(box, session)).toEqual([]);
  // While it runs it would send a request to find out whether there is such a model.
  box.command('session.model', { model: 'other' }, { to: session });
  box.send(session, 'more');
  await box.turns(session, 2);
  expect(asked).toEqual(['start huge max', 'send', 'send']);
  expect(notes(box, session)).toEqual([expect.stringContaining('"other" holds from its next')]);
  expect(box.state(session)?.model).toBe('other');
});

test('what was chosen for a session wins over the default, until it is let go of', async () => {
  const { box, asked, hasAsked } = await world();
  setting(box, 'model/claude', 'middle');
  setting(box, 'effort/claude', 'low');
  const { session } = box.open('hello', { model: 'small' });
  await box.turns(session, 1);
  // The small one has no efforts.
  expect(asked.splice(0)).toEqual(['start small low', 'effort null', 'send']);
  const id = box.command('session.model', { model: 'large', effort: 'high' }, { to: session });
  expect(box.result(id)?.state).toBe('done');
  const odd = box.command('session.model', { model: 'large' }, { to: `${session}-not-there` });
  expect(box.result(odd)).toMatchObject({ state: 'refused', code: 'not_possible' });
  await hasAsked(2);
  setting(box, 'model/claude', 'small');
  box.send(session, 'more');
  await box.turns(session, 2);
  expect(asked.splice(0)).toEqual(['model large', 'effort high', 'send']);
  // What is left out stays.
  box.command('session.model', { model: null }, { to: session });
  expect(box.state(session)).toMatchObject({ model: null, effort: 'high' });
  box.send(session, 'more');
  await box.turns(session, 3);
  expect(asked).toEqual(['model small', 'effort null', 'send']);
});

test('a new default holds for a running turn with the model, and after it with the effort', async () => {
  const go = Promise.withResolvers<void>();
  const { box, asked, hasAsked } = await world({ hello: [{ do: 'wait', until: go.promise }] });
  const { session } = box.open('hello');
  await hasAsked(2);
  setting(box, 'effort/claude', 'high');
  setting(box, 'model/claude', 'middle');
  await hasAsked(3);
  // Whatever else it would ask, it would ask by then.
  await round();
  expect(asked.splice(0)).toEqual(['start large null', 'send', 'model middle']);
  go.resolve();
  await box.turns(session, 1);
  box.send(session, 'more');
  await box.turns(session, 2);
  expect(asked).toEqual(['effort high', 'send']);
});

test('a model that the session does not fit into waits until it does', async () => {
  const { box, asked, tooSmall } = await world({
    more: [{ do: 'compact', before: 900, after: 90 }],
  });
  tooSmall.add('small');
  const { session } = box.open('hello');
  await box.turns(session, 1);
  asked.splice(0);
  box.command('session.model', { model: 'small' }, { to: session });
  box.sessions.look();
  await box.until(() => notes(box, session).length === 1);
  box.sessions.look();
  // Not tried at each look, as nothing has changed.
  expect(asked.splice(0)).toEqual(['model small']);
  expect(notes(box, session)[0]).toContain('is too much for the model "small"');
  expect(box.state(session)).toMatchObject({ model: 'small' });
  tooSmall.clear();
  box.send(session, 'more');
  await box.turns(session, 2);
  expect(asked).toEqual(['send', 'model small']);
  expect(notes(box, session).slice(1)).toEqual([expect.stringContaining('compacted its context')]);
});

test('a session that is taken up with a smaller model has its old one to stay on', async () => {
  const steps = { hello: [{ do: 'answer-as', model: 'middle-1' }, { do: 'crash' }] } as const;
  const { box, asked, tooSmall } = await world(steps);
  tooSmall.add('small');
  const { session } = box.open('hello', { model: 'small' });
  // It carries on in another process.
  await box.turns(session, 2);
  expect(asked).toEqual([
    'start small null',
    'send',
    'start small null',
    'model middle',
    'model small',
    'send',
    'model small',
  ]);
  expect(notes(box, session).filter((text) => text.includes('too much'))).toHaveLength(1);
});

test('what it refuses though it lists it is as if it had none', async () => {
  const { box, asked, refuses } = await world();
  for (const what of ['model middle', 'model large', 'effort high']) refuses.add(what);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  asked.splice(0);
  box.command('session.model', { model: 'middle', effort: 'high' }, { to: session });
  box.send(session, 'more');
  await box.turns(session, 2);
  expect(asked).toEqual(['model middle', 'effort high', 'send']);
  expect(notes(box, session)).toHaveLength(2);
});

test('the state says which model answered, beside the one that was chosen', async () => {
  const go = Promise.withResolvers<void>();
  const { box } = await world({
    hello: [
      { do: 'answer-as', model: 'large-1' },
      { do: 'wait', until: go.promise },
      { do: 'answer-as', model: 'small-1' },
    ],
    more: [{ do: 'answer-as', model: 'small-1' }],
  });
  const { session } = box.open('hello', { model: 'large' });
  expect(box.state(session)?.answered).toBeNull();
  await box.until(() => box.state(session)?.answered?.model === 'large-1');
  go.resolve();
  await box.turns(session, 1);
  const first = box.state(session)?.turn?.id;
  expect(box.state(session)).toMatchObject({
    model: 'large',
    answered: { turn: first, model: 'small-1' },
  });
  box.send(session, 'more');
  await box.turns(session, 2);
  const second = box.state(session)?.turn?.id;
  expect(second).not.toBe(first);
  expect(box.state(session)?.answered).toEqual({ turn: second, model: 'small-1' });
  // A turn that nobody answered leaves it.
  box.send(session, 'quiet');
  await box.turns(session, 3);
  expect(box.state(session)?.answered).toEqual({ turn: second, model: 'small-1' });
});
