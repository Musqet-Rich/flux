// @vitest-environment happy-dom
import { expect, test } from 'vitest';

import { idOf, madeRow } from '../../test/made-row.ts';
import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';

const open = idOf('one');
const notice = ({ page }: OpenPage): string =>
  page.querySelector('.newer-app')?.textContent ?? 'nothing';
// The relay was put in place of another, which breaks each line, and serves this app since.
const serves = async (one: OpenPage, version: string): Promise<void> => {
  one.served.is = version;
  one.box(() => {
    one.seam.line.events.closed();
    one.parts.connection.tryNow();
    one.seam.line.hello();
  });
  await one.settled();
};
const begin = (): OpenPage => openPage([madeRow('one')], { open });

test('a newer app is offered and never loaded by itself, and what is written goes with it', async () => {
  const one = begin();
  await one.settled();
  expect(notice(one)).toBe('nothing');
  await serves(one, '3.0.0');
  expect(notice(one)).toBe('nothing');
  await serves(one, '3.1.0-rc.1');
  expect(notice(one)).toContain('A newer version of this app is there: 3.1.0-rc.1.');
  expect(one.served.handed).toBeUndefined();
  one.click('Reload');
  // Whoever is asked by the browser and stays may write on.
  one.parts.drafts.of(open).set('Half');
  expect(one.served.handed?.()).toContain('Half');
});

test('what would be lost is said first, and again if there is more by then', async () => {
  const one = begin();
  await serves(one, '3.1.0');
  one.parts.fresh.repo.set({ is: 'address', text: 'example.com/team/web' });
  one.click('Reload');
  expect(notice(one)).toContain('you lose: the repo that you chose for a new session.');
  expect(one.served.handed).toBeUndefined();
  one.parts.attached.add('', [new File(['a'], 'a.txt')]);
  one.click('Reload all the same');
  expect(notice(one)).toContain('the files that you added, the repo');
  expect(one.served.handed).toBeUndefined();
  one.click('Reload all the same');
  expect(one.served.handed).toBeDefined();
});

test('a browser that keeps nothing loses what is written, which is said first', async () => {
  const one = begin();
  await serves(one, '3.1.0');
  one.served.isKeeping = false;
  one.parts.drafts.of(open).set('Half');
  one.click('Reload');
  expect(notice(one)).toContain('you lose: all that you have written.');
  expect(notice(one)).not.toContain('stays');
  expect(one.served.handed).toBeUndefined();
  one.click('Reload all the same');
  expect(one.served.handed).toBeDefined();
});

test('it can be put off until there is a still newer one, and is on the help page meanwhile', async () => {
  const one = begin();
  await serves(one, '3.1.0');
  one.click('Later');
  expect(notice(one)).toBe('nothing');
  expect(document.activeElement?.tagName).toBe('OUTPUT');
  one.box(() => {
    one.parts.navigation.openSettings('help');
  });
  expect(notice(one)).toContain('3.1.0');
  one.box(() => {
    one.parts.navigation.closeSettings();
  });
  expect(notice(one)).toBe('nothing');
  await serves(one, '3.1.1');
  expect(notice(one)).toContain('3.1.1');
});
