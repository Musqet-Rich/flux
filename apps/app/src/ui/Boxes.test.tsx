// @vitest-environment happy-dom
import { act } from 'react';
import { expect, test, vi } from 'vitest';

import type { OpenPage } from '../../test/OpenPage.tsx';
import { openPage } from '../../test/OpenPage.tsx';
import { choosers } from '../../test/choosers.ts';
import type { HandNetwork } from '../../test/hand-network.ts';
import { four, handNetwork, member, people } from '../../test/hand-network.ts';
import { madeInfo } from '../../test/made-offers.ts';
import { madeValue } from '../../test/made-value.ts';

const { workshop, harbour, phone, tablet } = people;
const lost = 'Was it lost or stolen?';

const begin = (network: HandNetwork | undefined = handNetwork(), page = 'boxes'): OpenPage =>
  openPage([], { settings: { page }, network });
const text = (one: OpenPage): string => choosers.dialog(one.page).textContent;
const input = (one: OpenPage, selector: string): HTMLInputElement => {
  const found = choosers.dialog(one.page).querySelector<HTMLInputElement>(selector);
  if (found === null) throw new Error(`there is no ${selector}`);
  return found;
};
const write = (one: OpenPage, selector: string, value: string): void => {
  const field = input(one, selector);
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
// A tap counts only on what was in sight for half a second.
const settledClick = (one: OpenPage, name: string): void => {
  const now = performance.now();
  const clock = vi.spyOn(performance, 'now').mockReturnValue(now + 600);
  one.click(name);
  clock.mockRestore();
};
const ticks = (one: OpenPage): (string | boolean)[][] =>
  [...one.page.querySelectorAll<HTMLInputElement>('.pick input')].map((tick) => [
    tick.closest('label')?.querySelector('.grow')?.firstChild?.textContent ?? '',
    tick.checked,
    tick.disabled,
  ]);
const facts = (name: string): string =>
  madeValue(1, 'box.info', { name, version: '3.0.1', features: [], addresses: null, relays: null });

test('each box is there with its name, how it is, its version, and whether it is limited', () => {
  const network = handNetwork([
    ...four,
    { id: 'small'.padEnd(22, '-'), type: 'limited', name: 'Small', through: workshop, time: 1 },
  ]);
  const one = begin(network);
  one.box(() => {
    one.seam.line.entries(facts('workshop.local'));
    one.seam.line.live('boxes', { box: harbour, awake: false, last: 1 });
  });
  const rows = [...one.page.querySelectorAll('.box-row')].map(({ textContent }) => textContent);
  expect(rows[0]).toBe('workshop.localAwake, this app is connected to it, Flux 3.0.1');
  expect(rows[1]).toMatch(/^HarbourAway, last contact \d+d ago$/u);
  expect(rows[2]).toBe('SmallAway, limited');
  one.box(() => {
    one.seam.line.events.closed();
  });
  expect(text(one)).toContain('Disconnected.');
  expect(one.page.querySelector('.box-row')?.textContent).toContain('Not known now');
});

test('a box is called anew for all devices, and goes back to the name of its computer', async () => {
  const one = begin();
  one.box(() => {
    one.seam.line.entries(facts('workshop.local'));
  });
  write(one, '.box-more input', '  Shed ');
  one.click('Save');
  const sent = one.seam.line.last('value.set');
  expect(sent.params).toMatchObject({
    body: { name: `box/${workshop}/name`, value: 'Shed' },
    stamp: null,
  });
  one.box(() => {
    one.seam.line.answer(sent, { stamp: 7 });
    one.seam.line.entries(madeValue(7, 'setting', { name: `box/${workshop}/name`, value: 'Shed' }));
  });
  await one.settled();
  expect(one.page.querySelector('.box-row b')?.textContent).toBe('Shed');
  expect(text(one)).toContain('Saved.');
  one.click('Use the name of its computer');
  expect(one.seam.line.last('value.set').params).toMatchObject({ body: { value: null }, stamp: 7 });
});

test('what is left on a box shows once it is opened, with no way to remove it here', async () => {
  const one = begin();
  expect(one.seam.line.asked('box.left')).toEqual([]);
  const rows = [...one.page.querySelectorAll<HTMLElement>('.box-row')];
  act(() => {
    rows[1]?.click();
  });
  const asked = one.seam.line.last('box.left');
  expect(asked.to).toBe(harbour);
  expect(text(one)).not.toContain('Left on this computer');
  const path = '/data/worktrees/<b>one</b>-1';
  one.box(() => {
    one.seam.line.answer(asked, { folders: [{ path, since: 1 }] });
  });
  await one.settled();
  const left = one.page.querySelector('.left-folders');
  expect(left?.textContent).toMatch(
    /^Left on this computer\. Look inside before you remove it yourself\.\/data\/worktrees\/<b>one<\/b>-1 \d+d ago$/u,
  );
  expect(left?.querySelector('button')).toBeNull();
});

test('a box that cannot say what is left on it shows nothing of it', async () => {
  const one = begin();
  act(() => {
    one.page.querySelector<HTMLElement>('.box-row')?.click();
  });
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('box.left'), 'unsupported');
  });
  await one.settled();
  expect(one.page.querySelector('.left-folders')).toBeNull();
});

test('a name is shown as text, whatever it says', () => {
  const name = '<img src=x onerror=alert(1)>';
  const one = begin(handNetwork([member(workshop, { type: 'full', name })]));
  expect(text(one)).toContain(name);
  expect(one.page.querySelector('dialog:not(.new-menu) img')).toBeNull();
});

test('the last full box cannot be removed, and says why', () => {
  const one = begin(handNetwork(four.filter(({ id }) => id !== harbour)));
  expect(() => one.button('Remove Workshop')).toThrow('no button');
  expect(text(one)).toContain('This is your last full box');
});

test('a removal is asked for twice, and lists everybody with what is ticked since the loss', () => {
  const network = handNetwork();
  const one = begin(network);
  one.click('Remove Harbour');
  expect(document.activeElement?.textContent).toBe('Remove Harbour?');
  expect(ticks(one)).toEqual([
    ['Tablet', false, false],
    ['My phone', false, true],
    ['Workshop', false, true],
  ]);
  choosers.choose(one.page, lost, 'Yes');
  // Not before it is said since when.
  expect(one.button('Go on').hasAttribute('disabled')).toBe(true);
  write(one, '[type="datetime-local"]', '1970-01-01T00:00');
  expect(ticks(one)[0]).toEqual(['Tablet', true, false]);
  one.click('Go on');
  expect(document.activeElement?.textContent).toBe('Remove Harbour and one other for good?');
  expect(text(one)).toContain('What it has copied it keeps, and what it did before stays done.');
  expect(text(one)).toContain('What is left for you to do');
  // The finger that went on is not one that says yes.
  one.click('Yes, remove');
  expect(network.removals).toEqual([]);
  settledClick(one, 'Yes, remove');
  expect(network.removals).toEqual([{ members: [harbour, tablet], keep: [phone, workshop] }]);
});

test('it is not removed until a box knows of it, and that is said', () => {
  const network = handNetwork();
  const one = begin(network);
  one.click('Remove Harbour');
  one.click('Go on');
  settledClick(one, 'Yes, remove');
  expect(text(one)).toContain('Removal not confirmed yet: Harbour.');
  one.box(() => {
    network.removed.set([{ member: { id: harbour, name: 'Harbour' }, isKnown: true }]);
  });
  expect(text(one)).toContain('Removed: Harbour. Each of your other boxes learns of it');
  // It was not lost, so there is nothing left to do.
  expect(text(one)).not.toContain('What is left for you to do');
  // The next time the page is opened that is no news, but one that is not done yet would be.
  one.click('Appearance');
  one.click('Boxes');
  expect(text(one)).not.toContain('Removed: Harbour');
});

test('one that is removed somewhere else meanwhile is not asked about any more', () => {
  const network = handNetwork();
  const one = begin(network);
  one.click('Remove Harbour');
  one.box(() => {
    network.members.set(four.filter(({ id }) => id !== harbour));
  });
  expect(text(one)).toContain('It is not a member any more');
  one.click('Back to the list');
  expect(text(one)).toContain('This is your last full box');
  expect(network.removals).toEqual([]);
});

test('the last full box stays also if the other went at the last step', () => {
  const network = handNetwork();
  const one = begin(network);
  one.click('Remove Harbour');
  expect(text(one)).toContain(`Id: ${harbour}`);
  one.click('Go on');
  one.box(() => {
    network.members.set(four.filter(({ id }) => id !== workshop));
  });
  expect(() => one.button('Yes, remove')).toThrow('no button');
  expect(text(one)).toContain('One full box has to stay.');
});

test('one full box has to stay', () => {
  const network = handNetwork();
  const one = begin(network);
  // Without a line no box is the one in reach, so both could be ticked.
  one.box(() => {
    one.seam.line.events.closed();
  });
  one.click('Remove Harbour');
  act(() => {
    input(one, '.pick:last-child input').click();
  });
  expect(text(one)).toContain('One full box has to stay.');
  expect(one.button('Go on').hasAttribute('disabled')).toBe(true);
});

test('with a pretend box there is nobody to add or remove', () => {
  const one = openPage([], { settings: { page: 'boxes' } });
  one.box(() => {
    one.seam.line.live('boxes', { box: workshop, awake: true });
  });
  expect(one.page.querySelectorAll('.box-row')).toHaveLength(1);
  expect(text(one)).not.toContain('Remove');
  one.click('Devices');
  expect(text(one)).toContain('This is a demo');
  expect(() => one.button('Add a device')).toThrow('no button');
});

test('a removal that no box knows of yet is said in the list as well, with the way to it', () => {
  const network = handNetwork();
  const one = openPage([], { network });
  expect(one.page.textContent).not.toContain('Removal not confirmed yet');
  one.box(() => {
    network.removed.set([
      { member: { id: tablet, name: 'Tablet' }, isKnown: false },
      { member: { id: harbour, name: 'Harbour' }, isKnown: true },
    ]);
  });
  expect(one.page.textContent).toContain('Removal not confirmed yet: Tablet.');
  one.click('More about it');
  expect(one.parts.navigation.now().settings).toEqual({ page: 'devices' });
  expect(text(one)).toContain('Open Flux here with a connection until this says Removed.');
  one.box(() => {
    network.removed.set([{ member: { id: tablet, name: 'Tablet' }, isKnown: true }]);
  });
  expect(one.page.textContent).not.toContain('Removal not confirmed yet');
});

test('a box without its folder for repos says so, and speaks of no session', async () => {
  const one = begin();
  one.click('Open terminal');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('terminal.where'), 'no_folder');
  });
  await one.settled();
  expect(text(one)).toContain('The folder where Workshop keeps its repos is not there now.');
  expect(text(one)).not.toContain('this session');
});

test('the terminal of a box runs there and not in a session, and what it said is kept', async () => {
  const one = begin();
  one.box(() => {
    one.seam.line.entries(
      madeValue(1, 'box.info', { ...madeInfo('Workshop'), features: ['terminal'] }),
    );
  });
  expect(one.seam.line.asked('terminal.where')).toEqual([]);
  one.click('Open terminal');
  const where = one.seam.line.last('terminal.where');
  expect([where.to, where.params]).toEqual([workshop, {}]);
  one.box(() => {
    one.seam.line.answer(where, { folder: '~' });
  });
  await one.settled();
  write(one, '.box-terminal input', 'uptime');
  one.click('Run');
  const run = one.seam.line.last('terminal.run');
  expect(run.to).toBe(workshop);
  expect(run.params).toEqual({ id: expect.any(String) as string, command: 'uptime' });
  one.click('Close terminal');
  expect(one.page.querySelector('.box-terminal .terminal')).toBeNull();
  one.click('Open terminal');
  expect(text(one)).toContain('Workshop:~$ uptime');
});

test('what is wrong with a box as a whole shows on its row, closed or not, until it is over', () => {
  const one = begin();
  const info = { version: '3.0.1', features: [] };
  const worries = (): string[] =>
    [...one.page.querySelectorAll('dialog:not(.new-menu) li > p.bad')].map(
      ({ textContent }) => textContent,
    );
  one.box(() => {
    one.seam.line.entries(madeValue(1, 'box.info', { ...info, diskLow: 1, opensRefused: 1 }));
  });
  expect(worries()).toEqual([
    expect.stringContaining('Little disk space is left.'),
    expect.stringContaining('as many new sessions within 24 hours as they may'),
  ]);
  one.box(() => {
    one.seam.line.entries(madeValue(2, 'box.info', info));
  });
  expect(worries()).toEqual([]);
});

test('says why the account of a box cannot be used, for as long as it is so', () => {
  const one = begin();
  const said = (): string[] =>
    [...one.page.querySelectorAll('dialog:not(.new-menu) li > p.small')].map(
      ({ textContent }) => textContent,
    );
  const state = { account: 'plan', signedIn: false, readAt: 1 };
  one.box(() => {
    one.seam.line.entries(madeValue(1, 'account.using', { account: 'plan' }));
    one.seam.line.entries(madeValue(2, 'account.state', state));
  });
  expect(said()).toEqual(['Claude Code is signed out here. Sign in on that computer itself.']);
  expect(one.page.querySelector('dialog:not(.new-menu) li > p.bad')).toBeNull();
  one.box(() => {
    one.seam.line.entries(madeValue(3, 'account.state', { ...state, signedIn: true }));
  });
  expect(said()).toEqual([]);
});
