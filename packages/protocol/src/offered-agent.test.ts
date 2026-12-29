import { expect, test } from 'vitest';

import { offeredAgent } from './offered-agent.ts';

// Each field has its bad values in golden/bad-fields.json, under `box.info`.

test('one that does not say which models it has is still an agent', () => {
  expect(offeredAgent({ id: 'claude', models: [] })).toBe(true);
  expect(offeredAgent({ id: 'claude' })).toBe(false);
});

test('a model says which efforts it has, also that it has none', () => {
  const model = { id: 'small', name: 'Small' };
  expect(offeredAgent({ id: 'claude', models: [{ ...model, efforts: [] }] })).toBe(true);
  expect(offeredAgent({ id: 'claude', models: [model] })).toBe(false);
});
