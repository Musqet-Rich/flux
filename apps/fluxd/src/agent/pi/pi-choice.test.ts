import { expect, test } from 'vitest';

import { pretendPi } from '../../../test/pretend-pi.ts';
import { AgentRefusedError } from '../agent-refused-error.ts';

test('its own model stands first in the list, by what it is', async () => {
  const pi = await pretendPi();
  const efforts = ['off', 'minimal', 'low', 'medium', 'high'];
  expect(pi.session.offers.models.slice(0, 2)).toEqual([
    { id: 'default', name: 'Default', about: 'large', runs: 'here/large', efforts },
    { id: 'here/large', name: 'large', about: 'here', runs: 'here/large', efforts },
  ]);
});

test('a model that what it holds does not fit into is not taken', async () => {
  const pi = await pretendPi();
  await expect(pi.session.setModel('here/small')).resolves.toBe('too-large');
  await expect(pi.session.setModel('here/plain')).resolves.toBe('set');
  expect(pi.got.filter(({ type }) => type === 'set_model')).toMatchObject([
    { provider: 'here', modelId: 'plain' },
  ]);
});

test('back to its own, and one that it has already is not asked for', async () => {
  const pi = await pretendPi();
  await pi.session.setModel('here/plain');
  await pi.session.setModel('default');
  await pi.session.setModel('here/large');
  expect(pi.got.filter(({ type }) => type === 'set_model')).toMatchObject([
    { modelId: 'plain' },
    { modelId: 'large' },
  ]);
});

test('an effort goes with it to the next model that has it', async () => {
  const pi = await pretendPi();
  pi.answers['set_thinking_level'] = ({ level }) => {
    pi.say({ type: 'thinking_level_changed', level });
    return {};
  };
  await pi.session.setEffort('high');
  await pi.session.setModel('here/plain');
  await expect(pi.session.setEffort('high')).rejects.toThrow(AgentRefusedError);
  pi.say({ type: 'thinking_level_changed', level: 'off' });
  await pi.session.setModel('here/large');
  await pi.session.setEffort(null);
  const asked = pi.got.filter(({ type }) => type === 'set_thinking_level');
  expect(asked.map(({ level }) => level)).toEqual(['high', 'high', 'medium']);
});

test('one that Pi refuses is refused, and it keeps the one it had', async () => {
  const pi = await pretendPi();
  pi.answers['set_model'] = () => ({ error: 'Model not found: here/none' });
  await expect(pi.session.setModel('here/none')).rejects.toThrow('Model not found: here/none');
  pi.answers['set_model'] = () => ({});
  await pi.session.setModel('default');
  expect(pi.got.filter(({ type }) => type === 'set_model')).toHaveLength(1);
});
