import type { OfferedAgent, OfferedModel } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeOffers } from '../../test/made-offers.ts';
import { realName } from './real-name.ts';

type Told = [id: string, name: string, runs?: string];

const offers = (...all: Told[]): OfferedAgent =>
  madeOffers({ models: all.map(([id, name, runs]) => ({ id, name, runs, efforts: [] })) });
const nameOf = (...all: [Told, ...Told[]]): string | undefined => {
  const offered = offers(...all);
  return realName.of(offered, offered.models[0] as OfferedModel);
};
const inList = (...all: Told[]): string[] => {
  const offered = offers(...all);
  return offered.models.map((one) => realName.inList(offered, one));
};

const own: Told = ['default', 'Default (recommended)', 'claude-opus-5-6'];
const opus: Told = ['opus', 'Opus', 'claude-opus-5-6'];

test('Claude Code: each model has the numbers of its full name, and the default is one of them', () => {
  // As `apps/fluxd/test/fixtures/claude/models.jsonl` has them.
  const all: [Told, ...Told[]] = [
    own,
    ['sonnet', 'Sonnet', 'claude-sonnet-5-6'],
    ['fable', 'Fable', 'claude-fable-5-2'],
    opus,
    ['haiku', 'Haiku', 'claude-haiku-5-5'],
  ];
  expect(nameOf(...all)).toBe('Opus 5.6');
  expect(inList(...all)).toEqual([
    'Default (recommended)',
    'Sonnet 5.6',
    'Fable 5.2',
    'Opus 5.6',
    'Haiku 5.5',
  ]);
});

test('Pi: the default is the model that its provider has by the same full name', () => {
  expect(
    nameOf(
      ['default', 'Default', 'here/big-model'],
      ['here/big-model', 'Big Model', 'here/big-model'],
    ),
  ).toBe('Big Model');
});

test.each<[string, string, string, string]>([
  ['a date is no version', 'Haiku', 'claude-haiku-4-5-20251001', 'Haiku 4.5'],
  ['nor is a year', 'GPT', 'gpt-5-2025-08-07', 'GPT 5'],
  ['nor are a month and a day', 'Gemini 2.5 Flash', 'gemini-2.5-flash-05-20', 'Gemini 2.5 Flash'],
  ['nor a month and a year', 'Command R', 'command-r-08-2024', 'Command R'],
  ['nor any other month', 'Command R7B', 'command-r7b-12-2024', 'Command R7B'],
  ['what is before that month is one', 'Command', 'command-7-12-2024', 'Command 7'],
  ['a year behind a version does not make it a month', 'GPT', 'gpt-5-2025', 'GPT 5'],
  ['a zero alone is one', 'Opus', 'claude-opus-5-0', 'Opus 5.0'],
  ['a size behind it is none', 'Opus', 'claude-opus-5-6[1m]', 'Opus 5.6'],
  ['numbers in front of the name are left', 'Sonnet', 'claude-3-5-sonnet-20241022', 'Sonnet'],
  ['a name that has them is as it is', 'Opus 5.6', 'claude-opus-5-6', 'Opus 5.6'],
  ['one that has the first gets the rest', 'Opus 5', 'claude-opus-5-6', 'Opus 5.6'],
  ['a name that is not in it', 'Best', 'claude-opus-5-6', 'Best'],
  ['only a whole word counts', 'Pus', 'claude-opus-5-6', 'Pus'],
])('%s', (_, name, runs, real) => {
  expect(inList(['one', name, runs])).toEqual([real]);
});

test('two that would be called the same keep the names they have', () => {
  expect(inList(opus, ['old', 'Opus 5', 'claude-opus-5-6'])).toEqual(['Opus', 'Opus 5']);
});

test('nor is one called what another falls back to', () => {
  const five: Told = ['five', 'Opus', 'claude-opus-5'];
  expect(
    inList(['one', 'Opus 5', 'claude-opus-5-6'], ['two', 'Opus 5.6', 'claude-opus-5-6'], five),
  ).toEqual(['Opus 5', 'Opus 5.6', 'Opus']);
  // The agent itself calls two of these the same.
  expect(inList(['one', 'Opus 5', 'claude-opus-5-6'], opus, five)).toEqual([
    'Opus 5',
    'Opus',
    'Opus',
  ]);
});

const names = (...all: OfferedAgent[]): string[] => realName.inLists(all).map(({ name }) => name);

test('on several boxes a model has its numbers only if they are the same on all', () => {
  const older: Told = ['opus', 'Opus', 'claude-opus-5-5'];
  expect(names(offers(opus), offers(opus))).toEqual(['Opus 5.6', 'Opus 5.6']);
  expect(names(offers(opus), offers(older))).toEqual(['Opus', 'Opus']);
  // One that does not say what runs does not agree either.
  expect(names(offers(opus), offers(['opus', 'Opus']))).toEqual(['Opus', 'Opus']);
  // Two models that only together would be called the same.
  expect(names(offers(opus), offers(['big', 'Opus 5.6']))).toEqual(['Opus', 'Opus 5.6']);
  expect(names(offers(['five', 'Opus 5', 'claude-opus-5-6']), offers(opus))).toEqual([
    'Opus 5',
    'Opus',
  ]);
});

test('the default has the full name if no other is that model, or more than one', () => {
  expect(nameOf(own)).toBe('claude-opus-5-6');
  expect(nameOf(own, opus, ['best', 'Best', 'claude-opus-5-6'])).toBe('claude-opus-5-6');
});

test('a default that says nothing of what is behind it has no name', () => {
  expect(nameOf(['default', 'Default'], ['opus', 'Opus'])).toBe(undefined);
});

test('what answered is named only if it is sure', () => {
  const [one, two] = [offers(own, opus), offers(own, opus, ['best', 'Best', 'claude-opus-5-6'])];
  expect(realName.ofAnswer(one, 'claude-opus-5-6')).toBe('Opus 5.6');
  expect(realName.ofAnswer(two, 'claude-opus-5-6')).toBe('claude-opus-5-6');
  expect(realName.ofAnswer(one, 'claude-fable-5-2')).toBe('claude-fable-5-2');
  expect(realName.ofAnswer(undefined, 'claude-opus-5-6')).toBe('claude-opus-5-6');
});
