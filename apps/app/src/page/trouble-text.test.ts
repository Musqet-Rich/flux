import { expect, test } from 'vitest';

import { troubleText } from './trouble-text.ts';

const nameless = (): undefined => {};

test('nothing wrong, nothing said', () => {
  expect(troubleText({ state: 'none' }, nameless)).toBeUndefined();
});

test('a removed device has nothing to try, and is told how to come back', () => {
  const said = troubleText({ state: 'removed' }, nameless);
  expect(said).toMatchObject({ canTry: false, takesLink: true });
  expect(said?.text).toContain('fluxd pair');
  expect(said?.text).toContain('the field Pairing link below');
});

test('one in dispute is told at which box that is settled, by its name if there is one', () => {
  const trouble = { state: 'refused', see: 'x'.repeat(22) } as const;
  expect(troubleText(trouble, () => 'attic')?.text).toContain('fluxd members on attic.');
  expect(troubleText(trouble, nameless)?.text).toContain(`on ${trouble.see}.`);
});

test('the others can be tried again, and say what to do', () => {
  const none = troubleText({ state: 'no_box' }, nameless);
  expect(none).toMatchObject({ canTry: true, takesLink: true });
  expect(none?.text).toContain('the field Pairing link below');
  expect(troubleText({ state: 'other_version' }, nameless)?.text).toContain('fluxd update');
});

test('that this device was removed is no fact while only some say so', () => {
  const [attic, barn] = [
    { id: 'x'.repeat(22), type: undefined, name: 'Attic' },
    { id: 'y'.repeat(22), type: undefined, name: undefined },
  ] as const;
  const one = troubleText({ state: 'said_removed', by: [attic] }, nameless);
  expect(one?.text).toContain('Attic says that this device was removed. That may be a lie');
  expect(one?.canTry).toBe(true);
  const two = troubleText({ state: 'said_removed', by: [attic, barn] }, nameless);
  expect(two?.text).toContain(`Attic, ${barn.id} say that`);
});
