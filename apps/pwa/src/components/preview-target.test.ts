import { expect, test } from 'vitest';

import { previewTarget } from './preview-target.ts';

const own = 'https://flux.example.com';

test('a Tailscale Serve address frames, and its bar shows the host with the port', () => {
  expect(previewTarget.of('https://box.tail1234.ts.net:5173', own)).toEqual({
    url: 'https://box.tail1234.ts.net:5173',
    host: 'box.tail1234.ts.net:5173',
    framable: true,
    blocked: null,
  });
});

test('the default port is left out of the host, and a path stays on the URL', () => {
  expect(previewTarget.of('https://preview.example.com/app/', own)).toMatchObject({
    url: 'https://preview.example.com/app/',
    host: 'preview.example.com',
    framable: true,
  });
});

test('an http address is kept for the new tab but not framed', () => {
  expect(previewTarget.of('http://box:3000', own)).toEqual({
    url: 'http://box:3000',
    host: 'box:3000',
    framable: false,
    blocked: 'http',
  });
});

test("an address on the PWA's own origin is not framed", () => {
  expect(previewTarget.of(`${own}/s/abc`, own)).toMatchObject({
    framable: false,
    blocked: 'same-origin',
  });
});

test('nothing set, or anything the protocol would refuse, is no target', () => {
  expect(previewTarget.of(undefined, own)).toBeNull();
  expect(previewTarget.of('javascript:alert(1)', own)).toBeNull();
  expect(previewTarget.of('not a url', own)).toBeNull();
});
