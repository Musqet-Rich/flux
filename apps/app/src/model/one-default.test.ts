import { expect, test } from 'vitest';

import { madeOffers } from '../../test/made-offers.ts';
import { modelOptions } from './model-options.ts';
import type { ModelChoice } from './offered-models.ts';
import { oneDefault } from './one-default.ts';

const own = { id: 'default', name: 'Default (recommended)', about: 'The large one', efforts: [] };
const opus = { id: 'opus', name: 'Opus', about: 'For most work', efforts: [] };
const small = { id: 'small', name: 'Small', runs: 'made-small', efforts: [] };
const full = 'claude-opus-5-6';

const none: ModelChoice = { model: null, effort: null };
const lines = (
  runs: { own?: string | null; opus?: string } = {},
  here = none,
  usual = none,
  name = own.name,
): string[] => {
  const offered = madeOffers({
    models: [
      { ...own, name, runs: full, ...('own' in runs && { runs: runs.own }) },
      { ...opus, runs: runs.opus ?? full },
      small,
    ],
  });
  const all = modelOptions(offered, here, usual);
  return oneDefault
    .models(offered, all, { here, usual })
    .map(({ name: called, about }) => [called, about].filter(Boolean).join(': '));
};
const chosen = (model: string): ModelChoice => ({ model, effort: null });
const both = 'Default (recommended): The large one';

test('the default of the agent itself is there once, with what the box says of it', () => {
  expect(lines()).toEqual(['Default: Opus 5.6: The large one', 'Opus 5.6: For most work', 'Small']);
});

test('it is there once too while another model is chosen for this session', () => {
  expect(lines({}, chosen('small'))).not.toContain(both);
});

test.each<[string, string[]]>([
  ['the settings chose another model', lines({}, none, chosen('small'))],
  ['the settings chose the model that it runs, by its own name', lines({}, none, chosen('opus'))],
  ['the settings chose it by this name', lines({}, none, chosen('default'))],
  ['it was chosen for this session', lines({}, chosen('default'))],
  ['the box does not say what it runs', lines({ own: null })],
])('both are there if %s', (_, shown) => {
  expect(shown).toContain(both);
  expect(shown).toHaveLength(4);
});

test('a model with a name of its own stays, also as the default of its agent', () => {
  expect(lines({}, none, none, 'Large')).toContain('Large: The large one');
});

test('of a box that has said nothing there is only the default', () => {
  const all = modelOptions(undefined, none, none);
  expect(oneDefault.models(undefined, all, { here: none, usual: none })).toBe(all.models);
});
