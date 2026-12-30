// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';

import { keepFile } from './keep-file.ts';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const start = (share: (data: { files: File[] }) => Promise<void>) => {
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:made');
  vi.stubGlobal('navigator', { share, standalone: true });
  return { click, keep: keepFile(navigator) };
};

test('only an app on the home screen of an iPhone needs a press', () => {
  const { keep } = start(() => Promise.resolve());
  expect(keep.needsPress).toBe(true);
  vi.stubGlobal('navigator', { standalone: false });
  expect(keepFile(navigator).needsPress).toBe(false);
  vi.stubGlobal('navigator', {});
  expect(keepFile(navigator).needsPress).toBe(false);
});

test('the person is asked where to, under a name that a disk takes', async () => {
  const names: string[] = [];
  const { click, keep } = start(({ files }) => {
    names.push(...files.map(({ name }) => name));
    return Promise.resolve();
  });
  await expect(keep.ask(new Blob(['x']), 'a/b.pdf')).resolves.toBe(true);
  expect(names).toEqual(['a_b.pdf']);
  expect(click).not.toHaveBeenCalled();
});

test('who leaves the question has not taken it, and where it cannot be asked it is saved', async () => {
  const no = new DOMException('left', 'AbortError');
  const left = start(() => Promise.reject(no));
  await expect(left.keep.ask(new Blob(['x']), 'a.pdf')).resolves.toBe(false);
  expect(left.click).not.toHaveBeenCalled();
  const other = start(() => Promise.reject(new TypeError('no files')));
  await expect(other.keep.ask(new Blob(['x']), 'a.pdf')).resolves.toBe(true);
  expect(other.click.mock.contexts).toMatchObject([{ download: 'a.pdf' }]);
});
