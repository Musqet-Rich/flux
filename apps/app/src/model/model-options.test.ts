import { expect, test } from 'vitest';

import { madeOffers } from '../../test/made-offers.ts';
import { defaultOptions } from './default-options.ts';
import { modelOptions } from './model-options.ts';
import { modelText } from './model-text.ts';

const none = { model: null, effort: null };
const names = (all: readonly { name: string }[]): string[] => all.map(({ name }) => name);

test('the default is named by what it comes to on this box', () => {
  const { models, efforts, meant } = modelOptions(madeOffers(), none, none);
  expect(names(models)).toEqual(['Default: Large', 'Large', 'Middle', 'Small']);
  expect(names(efforts)).toEqual(["Default: the agent's own", 'Low', 'Medium', 'High']);
  expect(meant).toMatchObject({ model: { id: 'default' }, effort: null, lacks: {} });
});

test('a model that is itself called the default is told from following the default', () => {
  const offered = madeOffers({
    models: [{ id: 'default', name: 'Default (recommended)', efforts: [] }],
  });
  expect(names(modelOptions(offered, none, none).models)).toEqual([
    "Default: the agent's own",
    'Default (recommended)',
  ]);
  expect(defaultOptions([{ name: 'Harbour', offered }], none).models[0]?.name).toBe(
    "The agent's own (default)",
  );
});

test('the default is named by the model behind it, and the list has the numbers too', () => {
  const offered = madeOffers({
    models: [
      { id: 'default', name: 'Default (recommended)', runs: 'claude-opus-5-6', efforts: [] },
      { id: 'opus', name: 'Opus', runs: 'claude-opus-5-6', efforts: [] },
    ],
  });
  const options = modelOptions(offered, none, none);
  expect(names(options.models)).toEqual(['Default: Opus 5.6', 'Default (recommended)', 'Opus 5.6']);
  expect(options.name).toBe('Opus 5.6');
  const both = defaultOptions([{ name: 'Harbour', offered }], none);
  expect(names(both.models)).toEqual([
    "The agent's own, Opus 5.6 (default)",
    'Default (recommended)',
    'Opus 5.6',
  ]);
});

test('the efforts are those of the model, and another default is the only default', () => {
  const usual = { model: 'small', effort: 'low' };
  const { models, efforts } = modelOptions(madeOffers(), { ...none, model: 'middle' }, usual);
  expect(models[0]?.name).toBe('Default: Small');
  expect(names(efforts)).toEqual(['Default: Low', 'Low']);
});

test('what a box lacks is said, and is still there to see', () => {
  const chosen = { model: 'huge', effort: 'extreme' };
  const { models, efforts, meant } = modelOptions(madeOffers(), chosen, none);
  expect(models.at(-1)).toEqual({ value: 'huge', name: 'huge (not there)' });
  expect(efforts.at(-1)).toEqual({ value: 'extreme', name: 'Extreme (not with this model)' });
  expect(modelText.lackText(meant, 'Harbour')).toBe(
    "Harbour does not have the model huge, so it runs on the agent's own. " +
      'Large does not have the effort extreme, so it runs with its own.',
  );
});

test('of a box that has not said what it has, only the default can be chosen', () => {
  const { models, efforts } = modelOptions(undefined, { model: 'middle', effort: null }, none);
  expect(names(models)).toEqual(['Default: as your box has it', 'middle']);
  expect(efforts).toHaveLength(1);
});

const on = (name: string, runs: string) => ({
  name,
  offered: madeOffers({ models: [{ id: 'opus', name: 'Opus', runs, efforts: [] }] }),
});

test('a default that is another version on another box is named without one', () => {
  const [one, two] = [on('Harbour', 'claude-opus-5-6'), on('Attic', 'claude-opus-5-5')];
  expect(names(defaultOptions([one, one], none).models).slice(1)).toEqual(['Opus 5.6']);
  expect(names(defaultOptions([one, two], none).models).slice(1)).toEqual(['Opus']);
});

test('a default is offered if any box has it, and the others are named', () => {
  const small = madeOffers().models.slice(-1);
  const boxes = [
    { name: 'Harbour', offered: madeOffers() },
    { name: 'Attic', offered: madeOffers({ own: 'small', models: small }) },
    { name: 'Workshop', offered: undefined },
  ];
  const plain = defaultOptions(boxes, none);
  expect(names(plain.models)).toEqual(["The agent's own (default)", 'Large', 'Middle', 'Small']);
  expect(plain.modelNotes).toEqual([
    'Workshop has not said which models it has, so there is none to choose.',
  ]);
  const chosen = defaultOptions(boxes, { model: 'middle', effort: 'high' });
  expect(chosen.modelNotes[0]).toBe("Not on Attic: sessions there run on the agent's own.");
  expect(names(chosen.efforts)).toEqual(["The agent's own (default)", 'Low', 'High']);
  expect(chosen.effortNotes).toEqual([
    "Not with this model on Harbour and Attic: sessions there run with the agent's own effort.",
  ]);
});
