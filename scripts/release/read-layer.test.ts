import { expect, test } from 'vitest';

import { readLayer } from './read-layer.ts';
import { pretendImage } from './test/pretend-image.ts';

const tar = pretendImage.layerOf([{ name: 'flux/' }, { name: 'flux/a', text: 'a'.repeat(600) }]);

test('files and folders are given with who owns them and what they hold', () => {
  const common = { user: 0, group: 0 };
  expect(readLayer(tar)).toEqual([
    { ...common, name: 'flux/', isFolder: true, mode: 0o755, bytes: Buffer.alloc(0) },
    {
      ...common,
      name: 'flux/a',
      isFolder: false,
      mode: 0o644,
      bytes: Buffer.from('a'.repeat(600)),
    },
  ]);
});

// `x` and `L` give the entry after them another name or size, `1` to `4` are links and devices.
test.each(['1', '2', '3', '4', '6', 'x', 'g', 'L', '\0'])(
  'an entry of kind %j is refused',
  (type) => {
    const layer = pretendImage.layerOf([{ name: 'a', type }]);
    expect(() => readLayer(layer)).toThrow('neither a file nor a folder');
  },
);

test('one that is cut off, goes on after its end or is no tar file is refused', () => {
  expect(() => readLayer(tar.subarray(0, 1100))).toThrow('cut off');
  expect(() => readLayer(Buffer.concat([tar, Buffer.from('x')]))).toThrow('goes on after its end');
  expect(() => readLayer(Buffer.from('something'))).toThrow('not a plain tar file');
});

test('a number that is not written in octal digits is refused', () => {
  const odd = Buffer.from(tar);
  odd.write('9', 124);
  expect(() => readLayer(odd)).toThrow('number that cannot be read');
});

test('a folder with a size is refused', () => {
  const layer = pretendImage.layerOf([{ name: 'flux/', text: 'x' }]);
  expect(() => readLayer(layer)).toThrow('flux/ in a layer is a folder with a size');
});

// Each is a place in the header that says nothing here, but might to another reader.
test.each<[string, number, string]>([
  ['the front part of a long name', 345, 'srv'],
  ['a name behind the end of the name', 50, 'x'],
  ['a link', 157, 'x'],
  ['the name of a user', 265, 'root'],
  ['the number of a device', 329, '0000001'],
  ['the rest of the header', 505, 'x'],
  ['a number written in another way', 124, '       0000\0'],
])('a header with %s is refused', (_, at, text) => {
  const layer = pretendImage.layerOf([{ name: 'a', odd: [at, text] }]);
  expect(() => readLayer(layer)).toThrow(/not .*as Docker writes it/u);
});

test('a sum that is wrong, and bytes behind a file, are refused', () => {
  const sum = Buffer.from(tar);
  sum.write('0', 149);
  sum.write('7', 150);
  expect(() => readLayer(sum)).toThrow(/not .*as Docker writes it/u);
  const behind = Buffer.from(tar);
  behind.write('x', 1024 + 700);
  expect(() => readLayer(behind)).toThrow('goes on after its end');
});

test('one that ends too early or too late is refused', () => {
  expect(() => readLayer(tar.subarray(0, -512))).toThrow('does not end');
  expect(() => readLayer(Buffer.concat([tar, Buffer.alloc(512)]))).toThrow('does not end');
});
