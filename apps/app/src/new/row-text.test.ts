import type { OfferedAgent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeOffers } from '../../test/made-offers.ts';
import { modelOptions } from '../model/model-options.ts';
import type { RepoChoice } from './repo-choice.ts';
import { repoChoice } from './repo-choice.ts';
import { rowText } from './row-text.ts';

const none = { model: null, effort: null };
const agentOwn = { model: false, effort: false };
type Runs = Parameters<typeof rowText.model>[0];

const runs = (
  choice: Partial<typeof none | Record<'model' | 'effort', string>> = {},
  fromSettings = agentOwn,
  offered: OfferedAgent | undefined = madeOffers(),
  agent = 'claude',
): Runs => {
  const chosen = { ...none, ...choice };
  return {
    tool: { isUsual: agent === 'claude', meant: agent } as Runs['tool'],
    options: modelOptions(offered, chosen, none),
    choice: chosen,
    fromSettings,
  };
};

test('with nothing chosen it says what the default is, and that it is one', () => {
  expect(rowText.model(runs())).toEqual({
    shown: ['Large', 'Default'],
    says: "Large, the agent's own default; effort, the agent's own default",
  });
});

test('what was chosen in the settings is said to be from there', () => {
  expect(rowText.model(runs({}, { model: true, effort: true })).says).toBe(
    'Large, the default from Settings; effort, the default from Settings',
  );
});

test('what was chosen for this session is named as it is', () => {
  expect(rowText.model(runs({ model: 'default', effort: 'high' }))).toEqual({
    shown: ['Large', 'High'],
    says: 'Large; effort High',
  });
});

test('a model without efforts stands alone', () => {
  expect(rowText.model(runs({ model: 'small' }))).toEqual({ shown: ['Small'], says: 'Small' });
});

test('a box that has not said what it has gives only the default', () => {
  const offered = madeOffers({ models: [] });
  expect(rowText.model(runs({}, agentOwn, offered))).toEqual({
    shown: ['Default'],
    says: "the agent's own default",
  });
});

test('an agent that is not the usual one comes first', () => {
  const offered = madeOffers({ id: 'pi' });
  expect(rowText.model(runs({ model: 'small' }, agentOwn, offered, 'pi'))).toEqual({
    shown: ['Pi', 'Small'],
    says: 'Pi; Small',
  });
});

type Place = Parameters<typeof rowText.place>[0];
const place = (choice: RepoChoice, name: string, more: Partial<Place> = {}): Place => ({
  chosen: { value: '', name, choice },
  repo: repoChoice.meant(choice, 'here'),
  branch: '',
  isBranchWrong: false,
  ...more,
});
const noRepo = place(repoChoice.none, 'No repo');
const listed: RepoChoice = { is: 'listed', repo: { remote: 'example.com/team/web' } };
const address = (text: string): Place => place({ is: 'address', text }, 'A repo by its address…');

test('no repo, or the end of the path of a folder, which is said in full', () => {
  expect(rowText.place(noRepo, ' ')).toEqual({ shown: ['No repo'], says: 'No repo' });
  expect(rowText.place(noRepo, '/work/shop/ ')).toEqual({
    shown: ['shop'],
    says: 'the folder /work/shop/',
  });
  expect(rowText.place(noRepo, '/')).toEqual({ shown: ['/'], says: 'the folder /' });
});

test('a repo has its name and its branch, whatever folder was written before', () => {
  expect(rowText.place(place(listed, 'web'), '/work')).toEqual({ shown: ['web'], says: 'web' });
  expect(rowText.place(place(listed, 'web', { branch: ' mend/cart ' }), '')).toEqual({
    shown: ['web', 'mend/cart'],
    says: 'web, on the branch mend/cart',
  });
});

test('of an address only the name of the repo is there, and nothing of one that is none', () => {
  const secret = 'https://me:made-up-token@example.com/team/shop.git'; // secrets-allow: made up
  expect(rowText.place(address(secret), '').says).toBe('shop');
  expect(rowText.place(address('the web one'), '').says).toBe('A repo by its address…');
});

test('a branch that is none is not repeated', () => {
  const wrong = place(listed, 'web', { branch: 'a b', isBranchWrong: true });
  expect(rowText.place(wrong, '')).toEqual({ shown: ['web'], says: 'web' });
});
