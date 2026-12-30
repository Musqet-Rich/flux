// @vitest-environment happy-dom
import { expect, onTestFinished, test, vi } from 'vitest';

import { prepareFile } from './prepare-file.ts';

const png = '\u0089PNG\r\n\u001A\n';
const jpeg = '\u00FF\u00D8\u00FF\u00E1 GPS';

const fileOf = (content: string, name: string, type = ''): File =>
  new File([Uint8Array.from(content, (letter) => Number(letter.codePointAt(0)))], name, { type });

interface Canvas {
  // Of a pixel: 255 is not see-through.
  alpha?: number;
  // How large it comes out as PNG.
  pngSize?: number;
}

// A browser that can read every picture, and what it was asked to draw and to write.
const browser = (
  width: number,
  height: number,
  { alpha = 255, pngSize = 10 }: Canvas = {},
): { drawn: number[][]; written: string[]; read: ReturnType<typeof vi.fn> } => {
  const drawn: number[][] = [];
  const written: string[] = [];
  const read = vi.fn<() => Promise<unknown>>(() =>
    Promise.resolve({ width, height, close: () => {} }),
  );
  vi.stubGlobal('createImageBitmap', read);
  const pen = {
    drawImage: (...[, , , ...size]: number[]) => drawn.push(size),
    getImageData: () => ({ data: [0, 0, 0, 255, 0, 0, 0, alpha] }),
  };
  const sizes: ReadonlyMap<string, number> = new Map([['image/png', pngSize]]);
  const { prototype } = HTMLCanvasElement;
  const context = vi.spyOn(prototype, 'getContext').mockReturnValue(pen as never);
  const blob = vi.spyOn(prototype, 'toBlob').mockImplementation((done, type = '') => {
    written.push(type);
    done(new Blob([new Uint8Array(sizes.get(type) ?? 5)], { type }));
  });
  onTestFinished(() => {
    context.mockRestore();
    blob.mockRestore();
    vi.unstubAllGlobals();
  });
  return { drawn, written, read };
};

test('a photo is drawn anew, no larger than the model sees it, the right way up and as JPEG', async () => {
  const { drawn, written, read } = browser(4032, 3024);
  const { name, blob, isAsItWas } = await prepareFile(fileOf(jpeg, 'IMG_1.HEIC', 'image/heic'));
  expect(drawn).toEqual([[2576, 1932]]);
  expect(written).toEqual(['image/jpeg']);
  expect([name, blob.type, blob.size, isAsItWas]).toEqual([
    'IMG_1.jpg',
    'image/jpeg',
    5,
    undefined,
  ]);
  expect(read.mock.calls[0]?.[1]).toEqual({ imageOrientation: 'from-image' });
});

test('a small picture keeps its size and its name, and is drawn anew all the same', async () => {
  const { drawn } = browser(640, 480);
  const file = fileOf(jpeg, 'a.photo.jpeg', 'image/jpeg');
  const { name, blob } = await prepareFile(file);
  expect(drawn).toEqual([[640, 480]]);
  expect(name).toBe('a.photo.jpeg');
  expect(blob).not.toBe(file);
});

test('a screenshot stays PNG, unless that is too large', async () => {
  browser(100, 100);
  await expect(prepareFile(fileOf(png, 'a.png', 'image/png'))).resolves.toMatchObject({
    name: 'a.png',
    blob: { type: 'image/png' },
  });
  browser(2000, 2000, { pngSize: 3_750_001 });
  await expect(prepareFile(fileOf(png, 'a.png', 'image/png'))).resolves.toMatchObject({
    name: 'a.jpg',
    blob: { type: 'image/jpeg' },
  });
});

test('what is see-through stays so, however large it is', async () => {
  browser(2000, 2000, { alpha: 0, pngSize: 3_750_001 });
  await expect(prepareFile(fileOf('RIFF1234WEBP', 'a.webp'))).resolves.toMatchObject({
    name: 'a.png',
    blob: { type: 'image/png' },
  });
});

test('a picture that this browser cannot read goes as it is, and is marked so', async () => {
  vi.stubGlobal('createImageBitmap', () => Promise.reject(new DOMException('no')));
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });
  const file = fileOf('ftypheic', 'IMG_1.HEIC');
  const { name, blob, isAsItWas } = await prepareFile(file);
  expect([name, blob]).toEqual(['IMG_1.HEIC', file]);
  expect(isAsItWas).toBe(true);
});

test('a GIF, a WebP that moves, an SVG and a text are sent untouched', async () => {
  const { read } = browser(1, 1);
  const files = [
    fileOf('GIF89a', 'a.gif', 'image/gif'),
    fileOf('RIFF1234WEBPVP8X1234\u0002', 'a.webp', 'image/webp'),
    fileOf('<svg/>', 'a.svg', 'image/svg+xml'),
    fileOf('hello', 'a.txt', 'text/plain'),
    fileOf('hello', ''),
  ];
  const all = await Promise.all(files.map((file) => prepareFile(file)));
  expect(all.map(({ blob }) => blob)).toEqual(files);
  expect(all.map(({ name }) => name)).toEqual(['a.gif', 'a.webp', 'a.svg', 'a.txt', 'file']);
  // Of a WebP that is said, as a camera may have made it.
  expect(all.map(({ isMoving }) => isMoving === true)).toEqual([false, true, false, false, false]);
  expect(read).not.toHaveBeenCalled();
});
