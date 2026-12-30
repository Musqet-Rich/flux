import type { OfferedAgent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { openWorld, type OpenWorld } from '../../test/open-world.ts';

const model = (id: string, ...efforts: string[]): object => ({ id, name: id, efforts });
const offers = [
  { id: 'claude', models: [model('big', 'low', 'high'), model('small')] },
  { id: 'pi', models: [] },
] as OfferedAgent[];

const offering = async (role: 'lead' | 'director' = 'lead'): Promise<OpenWorld> => {
  const world = await openWorld(role);
  const body = { version: '3.0.0', features: [], agents: offers };
  world.box.store.append([{ kind: 'box.info', body }]);
  return world;
};

test('what it says of the session is taken', async () => {
  const { ask, orders } = await offering();
  const wishes = { title: ' Mend\u0007 it \nnow', agent: 'claude', model: 'big', effort: 'high' };
  expect(await ask({ message: 'Do this.', ...wishes })).toMatchObject({ failed: false });
  expect(orders()[0]).toMatchObject({ ...wishes, title: 'Mend  it ' });
});

test('what it leaves out, or gives as null, is as the operator has set', async () => {
  const { ask, orders } = await offering();
  const nothing = { title: null, agent: null, model: null, effort: null, repo: null, branch: null };
  await ask({ message: 'Do this.' });
  await ask({ message: 'Do this.', ...nothing, worktree: null });
  expect(orders()[0]).toMatchObject({ agent: 'claude', title: 'Do this' });
  expect(orders()[0]).not.toHaveProperty('model');
  expect(orders()[1]).toEqual(orders()[0]);
});

test('a Lead opens an agent that may only be a Builder, and the Director does not', async () => {
  const [lead, director] = [await offering(), await offering('director')];
  const input = { message: 'Do this.', agent: 'pi', model: 'whatever it takes' };
  expect(await lead.ask(input)).toMatchObject({ failed: false });
  expect(lead.opened()).toMatchObject([{ agent: 'pi' }]);
  const { text } = await director.ask(input);
  expect(text).toContain('cannot be opened here for this. These can: "claude".');
  expect(director.orders()).toEqual([]);
});

test.each([
  ['no message', { message: undefined }, 'The first message is missing.'],
  ['an empty message', { message: ' \n' }, 'The first message is missing.'],
  ['a message that is no text', { message: 7 }, 'The first message is missing.'],
  ['a title that is no text', { title: 7 }, '"title" could not be read.'],
  ['an empty kind of agent', { agent: '' }, '"agent" could not be read.'],
  ['a model that is no text', { model: {} }, '"model" could not be read.'],
  ['an empty effort', { effort: ' ' }, '"effort" could not be read.'],
  ['an unknown kind', { agent: 'other' }, 'These can: "claude", "pi".'],
  ['a model it does not list', { model: 'huge' }, 'It has: "big", "small".'],
  ['an effort it does not list', { effort: 'most' }, 'It has: "low", "high".'],
  ['an effort of a model without one', { model: 'small', effort: 'low' }, 'no effort to choose'],
])('%s is refused in words', async (_, input, words) => {
  const { ask, orders } = await offering();
  const answer = await ask({ message: 'Do this.', ...input });
  expect(answer.failed).toBe(true);
  expect(answer.text).toContain(words);
  expect(orders()).toEqual([]);
});
