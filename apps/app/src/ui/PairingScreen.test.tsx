// @vitest-environment happy-dom
import { keyPair } from '@flux/protocol';
import { act } from 'react';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';

import { until } from '../../test/hand-files.ts';
import { mount } from '../../test/mount.ts';
import { pairingAt } from '../../test/pairing-world.ts';
import { startAt, startWorld } from '../../test/start-world.ts';
import { KeepError } from '../line/keep-error.ts';
import type { AppStart } from '../start/app-start.ts';
import { Start } from './Start.tsx';

const pairBy = (page: HTMLElement, link: string): void => {
  const field = page.querySelector('input');
  if (field === null) throw new Error('there is no field');
  field.value = link;
  act(() => {
    field.form?.requestSubmit();
  });
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const show = async (start: AppStart, words: string): Promise<HTMLElement> => {
  const page = mount(<Start start={start} />);
  await until(() => {
    expect(page.textContent).toContain(words);
  });
  return page;
};

test('a key that could not be kept in the end leaves the way to try again with another link', async () => {
  const made = await startWorld();
  const { start } = made.visit(made.newLink());
  const { pairing: first } = await startAt(start, 'pairing');
  const page = await show(start, (await pairingAt(first, 'digits')).digits);
  const { change } = made.shelf;
  made.shelf.change = () => Promise.reject(new KeepError('no_storage'));
  await made.approve();
  await until(() => {
    expect(page.textContent).toContain('a full disk');
  });
  expect(page.textContent).toContain('fluxd pair');
  made.shelf.change = change;
  pairBy(page, made.newLink());
  const { pairing } = await startAt(start, 'pairing');
  await pairingAt(pairing, 'digits');
});

test('a browser that can make no key is not asked for another link', async () => {
  const made = await startWorld();
  const make = vi.spyOn(keyPair, 'make').mockRejectedValue(new DOMException('no'));
  onTestFinished(() => {
    make.mockRestore();
  });
  const page = await show(made.visit(made.newLink()).start, 'cannot make the kind of key');
  expect(page.querySelector('input')).toBeNull();
  expect(page.textContent).not.toContain('fluxd pair');
});
