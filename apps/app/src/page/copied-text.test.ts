// @vitest-environment happy-dom
import { expect, onTestFinished, test, vi } from 'vitest';

import { copiedText } from './copied-text.ts';

// A browser takes a promise of a text. This reads it when it has come.
class Promised {
  readonly given: Record<string, Promise<Blob>>;
  constructor(given: Record<string, Promise<Blob>>) {
    this.given = given;
  }
}

const clipboard = (isNew = true): { text: () => string | undefined; write: () => number } => {
  let held: string | undefined;
  const write = vi.fn<(all: Promised[]) => Promise<void>>(async ([one]) => {
    held = await (await one?.given['text/plain'])?.text();
  });
  const writeText = vi.fn<(text: string) => Promise<void>>((text) => {
    held = text;
    return Promise.resolve();
  });
  vi.stubGlobal('navigator', { clipboard: { write, writeText } });
  if (isNew) vi.stubGlobal('ClipboardItem', Promised);
  else Reflect.deleteProperty(globalThis, 'ClipboardItem');
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  return { text: () => held, write: () => write.mock.calls.length };
};

test('a text that is here is copied as it is', async () => {
  const { text } = clipboard();
  expect(await copiedText('a\u200B\n')).toBe(true);
  expect(text()).toBe('a\u200B\n');
});

test('one that is loaded is promised to the browser before it has come', async () => {
  const { text, write } = clipboard();
  const loaded = Promise.withResolvers<string>();
  const copied = copiedText(() => loaded.promise);
  expect(write()).toBe(1);
  loaded.resolve('all of it');
  expect(await copied).toBe(true);
  expect(text()).toBe('all of it');
});

test('and is written once it is here where a browser takes no promise', async () => {
  const { text, write } = clipboard(false);
  const held = globalThis.ClipboardItem;
  expect(held).toBeUndefined();
  expect(await copiedText(() => Promise.resolve('all of it'))).toBe(true);
  expect([text(), write()]).toEqual(['all of it', 0]);
});

test.each([true, false])('what could not be loaded is not copied (%s)', async (isNew) => {
  const { text } = clipboard(isNew);
  expect(await copiedText(() => Promise.reject(new DOMException('away')))).toBe(false);
  expect(text()).toBeUndefined();
});

test.each([true, false])(
  'nor is what nobody wants any more when it has come (%s)',
  async (isNew) => {
    const { text } = clipboard(isNew);
    const copied = await copiedText(
      () => Promise.resolve('late'),
      () => false,
    );
    expect(copied).toBe(false);
    expect(text()).toBeUndefined();
  },
);

test('without a clipboard nothing is', async () => {
  vi.stubGlobal('navigator', {});
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  expect(await copiedText('a')).toBe(false);
});
