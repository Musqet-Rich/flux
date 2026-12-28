// @vitest-environment happy-dom
import { act } from 'react';
import { afterEach, expect, test, vi } from 'vitest';

import { mount } from '../../test/mount.ts';
import { pairingAt } from '../../test/pairing-world.ts';
import type { StartWorld } from '../../test/start-world.ts';
import { pairedStart, startAt, startWorld } from '../../test/start-world.ts';
import type { AppStart } from '../start/app-start.ts';
import { Start } from './Start.tsx';

afterEach(() => {
  vi.unstubAllGlobals();
});

const show = async (start: AppStart, words: string): Promise<HTMLElement> => {
  const page = mount(<Start start={start} />);
  await vi.waitFor(() => {
    act(() => {});
    expect(page.textContent).toContain(words);
  });
  return page;
};
const click = (page: HTMLElement, name: string): void => {
  const button = [...page.querySelectorAll('button')].find((one) => one.textContent === name);
  act(() => {
    button?.click();
  });
};
const digitsOf = async ({ visit, newLink }: StartWorld) => {
  const { start } = visit(newLink());
  const { pairing } = await startAt(start, 'pairing');
  const { digits } = await pairingAt(pairing, 'digits');
  return { start, digits };
};

test('the first screen says what to do, and that a cleared browser can be the reason', async () => {
  const { visit } = await startWorld();
  const page = await show(visit().start, 'fluxd pair');
  expect(page.textContent).toContain('Open the link');
  expect(page.textContent).toContain('the browser has cleared what Flux kept');
  expect(page.querySelector('button')).toBeNull();
});

test('the digits stand there alone, for eyes and for ears, and no name is near them', async () => {
  const { start, digits } = await digitsOf(await startWorld());
  const page = await show(start, digits);
  const shown = page.querySelector('.digits');
  expect(shown?.querySelector('[aria-hidden]')?.textContent).toBe(digits);
  expect(shown?.querySelector('.unseen')?.textContent).toBe(digits.replaceAll(/\B/gu, ' '));
  // What the device calls itself, which may look like digits.
  expect(page.textContent).not.toContain('Phone');
  expect(page.textContent).toContain('If not, say no');
  // A screen reader hears that they have come.
  expect(shown?.closest('output')).not.toBeNull();
});

test('a pairing that ended says why and how to try again, and the digits are gone', async () => {
  const made = await startWorld();
  const { start, digits } = await digitsOf(made);
  const page = await show(start, digits);
  act(() => {
    made.box.end.end();
  });
  await vi.waitFor(() => {
    act(() => {});
    expect(page.textContent).toContain('was not let in');
  });
  expect(page.textContent).toContain('fluxd pair');
  expect(page.textContent).not.toContain(digits);
  expect(page.querySelector('button')).toBeNull();
});

test('who is paired already can go on or leave it', async () => {
  const { visit, newLink } = await pairedStart();
  const first = visit(newLink()).start;
  const page = await show(first, 'paired already');
  click(page, 'Leave it as it was');
  await startAt(first, 'ready');
  expect(page.textContent).toContain('Connecting to your boxes.');

  const second = visit(newLink()).start;
  const other = await show(second, 'paired already');
  click(other, 'Pair it anew');
  const { pairing } = await startAt(second, 'pairing');
  expect(pairing.now().is).not.toBe('asking');
});

test('a browser that cannot keep a key says so in plain words', async () => {
  const made = await startWorld();
  made.trial.read = () => Promise.resolve(null);
  const { start } = made.visit(made.newLink());
  const page = await show(start, 'Not paired');
  await vi.waitFor(() => {
    expect(page.textContent).toContain('This browser cannot keep the kind of key');
  });
  made.shelf.value = 'broken';
  const other = await show(made.visit().start, 'Flux cannot start here');
  expect(other.textContent).toContain('cannot be read any more');
});
