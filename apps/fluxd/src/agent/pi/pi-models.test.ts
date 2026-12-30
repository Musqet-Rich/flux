import { expect, test } from 'vitest';

import { piModels } from './pi-models.ts';

test('the efforts are those that Pi has with the model', () => {
  const model = { provider: 'a', id: 'one', name: 'One' };
  const efforts = (more: object): readonly string[] | undefined =>
    piModels.read({ ...model, ...more })?.efforts;
  expect(efforts({ reasoning: false })).toEqual([]);
  expect(efforts({ reasoning: true })).toEqual(['off', 'minimal', 'low', 'medium', 'high']);
  const thinkingLevelMap = { off: null, minimal: null, max: 'max' };
  expect(efforts({ reasoning: true, thinkingLevelMap })).toEqual(['low', 'medium', 'high', 'max']);
});

test('what is no model is left out, and one without a name has its id', () => {
  const models = [{ provider: 'unknown', id: 'unknown' }, 'none', { provider: 'a', id: 'x/one' }];
  expect(piModels.readAll({ models })).toEqual([{ id: 'a/x/one', name: 'x/one', efforts: [] }]);
  expect(piModels.parts('a/x/one')).toEqual({ provider: 'a', modelId: 'x/one' });
});
