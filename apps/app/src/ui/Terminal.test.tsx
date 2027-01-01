// @vitest-environment happy-dom
import { act } from 'react';
import { expect, onTestFinished, test, vi } from 'vitest';

import type { DetailsPage } from '../../test/details-page.ts';
import { detailsPage } from '../../test/details-page.ts';
import { box as home } from '../../test/hand-line.ts';
import { madeInfo } from '../../test/made-offers.ts';
import { idOf } from '../../test/made-row.ts';
import { madeValue } from '../../test/made-value.ts';

const withTerminal = { ...madeInfo('Harbour'), features: ['terminal'] };

// The details of a session on a box that has a terminal, at the tab of it.
const terminalPage = async (body: object = withTerminal): Promise<DetailsPage> => {
  const one = detailsPage({ folder: '/home/someone/shop' });
  one.box(() => {
    one.seam.line.entries(madeValue(9, 'box.info', body));
  });
  one.click('Terminal');
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('terminal.where'), { folder: '~/shop' });
  });
  await one.settled();
  return one;
};

const field = (one: DetailsPage): HTMLInputElement => {
  const found = one.page.querySelector<HTMLInputElement>('.tin input');
  if (found === null) throw new Error('there is nothing to type in');
  return found;
};

const type = (one: DetailsPage, text: string): void => {
  const input = field(one);
  act(() => {
    // As a browser does it: React listens to the property of the element itself.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const says = async (one: DetailsPage, said: object): Promise<void> => {
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('terminal.read'), said);
  });
  await one.settled();
};

const runs = async (one: DetailsPage, command: string): Promise<void> => {
  type(one, command);
  one.click('Run');
  one.box(() => {
    one.seam.line.answer(one.seam.line.last('terminal.run'), {});
  });
  await one.settled();
};

test('a command is typed, seen with its folder and colours, and over', async () => {
  const one = await terminalPage();
  expect(one.text()).toContain('Programs that ask for an answer do not work here.');
  await runs(one, 'git status');
  expect(one.seam.line.last('terminal.run').params).toMatchObject({
    session: idOf('one'),
    command: 'git status',
  });
  expect(field(one).value).toBe('');
  await says(one, { text: '<b>\u{1B}[31mred', end: { code: 1, signal: null } });
  expect(one.text()).toContain('Harbour:~/shop$ git status');
  expect(one.page.querySelector('.term pre')?.innerHTML).toBe(
    '&lt;b&gt;<span style="color: var(--ansi-1);">red</span>',
  );
  expect(one.text()).toContain('Ended with exit code 1.');
  expect(one.button('Run')).toBeDefined();
});

test('while it runs the same button stops it, and a second one is not started', async () => {
  const one = await terminalPage();
  const button = one.button('Run');
  expect(button.querySelector('.icon-run')).not.toBeNull();
  await runs(one, 'sleep 100');
  expect(one.button('Stop')).toBe(button);
  expect(button.querySelector('.icon-stop')).not.toBeNull();
  type(one, 'ls');
  act(() => {
    field(one).form?.requestSubmit();
  });
  expect(one.seam.line.asked('terminal.run')).toHaveLength(1);
  one.click('Stop');
  expect(one.seam.line.last('terminal.stop')).toBeDefined();
  await says(one, { text: '', end: { code: null, signal: 'SIGINT', why: 'stopped' } });
  expect(one.text()).toContain('Stopped.');
  expect(field(one).value).toBe('ls');
});

test('what a command said can be copied without its codes', async () => {
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  const one = await terminalPage();
  await runs(one, 'ls');
  await says(one, { text: '\u{1B}[1mREADME\u{1B}[0m\n', end: { code: 0, signal: null } });
  one.click('Copy what ls said');
  await one.settled();
  expect(write).toHaveBeenCalledWith('README\n');
});

test('what was said is still there after another tab', async () => {
  const one = await terminalPage();
  await runs(one, 'ls');
  one.click('Overview');
  await says(one, { text: 'README', end: { code: 0, signal: null } });
  one.click('Terminal');
  expect(one.text()).toContain('README');
});

test('one that may not have arrived is for the operator to run again or leave', async () => {
  const one = await terminalPage();
  type(one, 'ls');
  one.click('Run');
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('terminal.run'), 'away');
  });
  await one.settled();
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('terminal.read'), 'not_found');
  });
  await one.settled();
  expect(one.text()).toContain('Not sure this arrived.');
  one.click('Leave it');
  expect(one.text()).not.toContain('Not sure this arrived.');
  expect(one.seam.line.asked('terminal.run')).toHaveLength(1);
});

test('on a box that is too old, or asleep, nothing can be run, and the field stays as it is', async () => {
  const old = await terminalPage(madeInfo('Harbour'));
  expect(old.text()).toContain('Harbour has an older Flux, without a terminal.');
  type(old, 'ls');
  old.click('Run');
  expect(old.seam.line.asked('terminal.run')).toEqual([]);
  expect(old.button('Run').getAttribute('aria-disabled')).toBe('true');
  const one = await terminalPage();
  field(one).focus();
  type(one, 'ls');
  one.box(() => {
    one.seam.line.live('boxes', { box: home, awake: false });
  });
  expect(one.text()).toContain('Harbour is asleep or cannot be reached.');
  // Or a phone would close its keyboard.
  expect([field(one).disabled, field(one).readOnly]).toEqual([false, false]);
  expect(document.activeElement).toBe(field(one));
  type(one, 'ls -l');
  act(() => {
    field(one).form?.requestSubmit();
  });
  expect(one.seam.line.asked('terminal.run')).toEqual([]);
  expect(field(one).value).toBe('ls -l');
});

test('a press on Stop that comes too late does not run what is typed for later', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1000 });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const one = await terminalPage();
  await runs(one, 'sleep 1');
  type(one, 'ls');
  await says(one, { text: '', end: { code: 0, signal: null } });
  one.click('Run');
  expect(one.seam.line.asked('terminal.run')).toHaveLength(1);
  expect(field(one).value).toBe('ls');
  vi.setSystemTime(2000);
  one.click('Run');
  expect(one.seam.line.asked('terminal.run')).toHaveLength(2);
});

const refuses = async (one: DetailsPage, command: string, meanwhile?: string): Promise<void> => {
  type(one, command);
  one.click('Run');
  expect(field(one).value).toBe('');
  if (meanwhile !== undefined) type(one, meanwhile);
  one.box(() => {
    one.seam.line.refuse(one.seam.line.last('terminal.run'), 'busy');
  });
  await one.settled();
};

test('a command that was refused is in the field again, also after another tab', async () => {
  const one = await terminalPage();
  await refuses(one, 'git status');
  expect(field(one).value).toBe('git status');
  one.click('Overview');
  one.click('Terminal');
  expect(field(one).value).toBe('git status');
  // Whoever empties it means that.
  type(one, '');
  expect(field(one).value).toBe('');
  await runs(one, 'ls');
  expect(field(one).value).toBe('');
});

test('it does not take the place of what is typed meanwhile', async () => {
  const one = await terminalPage();
  await refuses(one, 'git status', 'ls');
  expect(field(one).value).toBe('ls');
});
