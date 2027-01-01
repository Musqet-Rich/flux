import { expect, test } from 'vitest';

import type { NewFields } from './new-fields.ts';
import { newFields } from './new-fields.ts';
import type { RepoChoice } from './repo-choice.ts';
import { repoChoice } from './repo-choice.ts';

const web: RepoChoice = { is: 'listed', repo: { remote: 'example.com/team/web' } };
const ofBox = (box: string): RepoChoice => ({ is: 'listed', repo: { box, folder: '/work/own' } });
const address: RepoChoice = { is: 'address', text: '' };
const secret = 'https://me:made-up-token@example.com/team/shop.git'; // secrets-allow: made up

const now = ({ folder, isInFolder, repo, branch }: NewFields): object => ({
  path: folder.now(),
  isInFolder: isInFolder.now(),
  repo: repo.now(),
  branch: branch.now(),
});

test('a path, an address and each branch stay with their line, and only the chosen one is in the fields', () => {
  const fields = newFields.make();
  const { toPlace } = fields.kept;
  toPlace({ is: 'folder' });
  fields.folder.set('/work/shop');
  toPlace(repoChoice.none);
  const nothing = { path: '', isInFolder: false, repo: { is: 'none' }, branch: '' };
  expect(now(fields)).toEqual(nothing);
  toPlace(web);
  fields.branch.set('mend/cart');
  toPlace(address);
  expect(now(fields)).toEqual({ ...nothing, repo: address });
  fields.repo.set({ is: 'address', text: secret });
  fields.branch.set('mend/shop');
  toPlace(web);
  expect(now(fields)).toEqual({ ...nothing, repo: web, branch: 'mend/cart' });
  toPlace({ is: 'folder' });
  expect(now(fields)).toEqual({ ...nothing, path: '/work/shop', isInFolder: true });
  toPlace(address);
  const again = { ...nothing, repo: { is: 'address', text: secret }, branch: 'mend/shop' };
  expect(now(fields)).toEqual(again);
});

test('what was taken out of a field does not come back', () => {
  const { kept, folder } = newFields.make();
  // As it comes from the page before this one.
  folder.set('/work/shop');
  kept.toPlace(repoChoice.none);
  kept.toPlace({ is: 'folder' });
  expect(folder.now()).toBe('/work/shop');
  folder.set('');
  kept.toPlace(repoChoice.none);
  kept.toPlace({ is: 'folder' });
  expect(folder.now()).toBe('');
});

test('a folder of the same name on another box has a branch of its own', () => {
  const { kept, branch } = newFields.make();
  kept.toPlace(ofBox('one'));
  branch.set('mend/cart');
  kept.toPlace(ofBox('two'));
  expect(branch.now()).toBe('');
});

test('the model and the effort stay with their agent', () => {
  const { kept, choice } = newFields.make();
  choice.set({ model: 'middle', effort: 'low' });
  kept.toAgent('claude', 'pi');
  expect(choice.now()).toEqual({ agent: 'pi', model: null, effort: null });
  kept.toAgent('pi', 'claude');
  expect(choice.now()).toEqual({ agent: 'claude', model: 'middle', effort: 'low' });
});

test('after a start nothing of it is left', () => {
  const fields = newFields.make();
  const { kept, folder, branch, choice, isInFolder } = fields;
  kept.toPlace(web);
  branch.set('mend/cart');
  kept.toPlace(address);
  fields.repo.set({ is: 'address', text: secret });
  choice.set({ model: 'middle', effort: 'low' });
  kept.toAgent('claude', 'pi');
  kept.toPlace({ is: 'folder' });
  folder.set('/work/shop');
  newFields.empty(fields, '');
  expect(isInFolder.now()).toBe(false);
  kept.toPlace({ is: 'folder' });
  expect(folder.now()).toBe('');
  kept.toPlace(address);
  expect(fields.repo.now()).toEqual(address);
  kept.toPlace(web);
  expect(branch.now()).toBe('');
  kept.toAgent('pi', 'claude');
  expect(choice.now()).toEqual({ agent: 'claude', model: null, effort: null });
});
