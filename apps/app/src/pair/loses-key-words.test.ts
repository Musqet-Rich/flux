import { expect, test } from 'vitest';

import { losesKeyWords } from './loses-key-words.ts';

const webkit = 'AppleWebKit/605.1.15 (KHTML, like Gecko)';
const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
const phone = `Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) ${webkit}`;
const chrome = 'AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36';

test.each([
  ['Safari on an iPhone', `${phone} Version/26.5 Mobile/15E148 Safari/604.1`, 5],
  ['Chrome on an iPhone', `${phone} CriOS/150.0.0.0 Mobile/15E148 Safari/604.1`, 5],
  ['Firefox on an iPhone', `${phone} FxiOS/150.0 Mobile/15E148 Safari/605.1.15`, 5],
  ['an iPad', `Mozilla/5.0 (iPad; CPU OS 26_5 like Mac OS X) ${webkit} CriOS/150.0.0.0`, 5],
  ['an iPad that calls itself a Mac', `${mac} ${webkit} Version/26.5 Safari/605.1.15`, 5],
])('%s: the bug, the update, and another device', (_, userAgent, maxTouchPoints) => {
  const { title, why, next } = losesKeyWords({ userAgent, maxTouchPoints });
  expect(title).toBe("Flux can't pair with this device");
  expect(why).toContain('a known bug in Safari');
  expect(next).toContain('update from Apple');
  expect(next).toContain('another device');
});

test('Safari on a Mac: the bug, the update, and another browser', () => {
  const userAgent = `${mac} ${webkit} Version/26.5 Safari/605.1.15`;
  const { title, why, next } = losesKeyWords({ userAgent, maxTouchPoints: 0 });
  expect(title).toBe("Flux can't pair with this browser");
  expect(why).toContain('a known bug in Safari');
  expect(next).toContain('update from Apple');
  expect(next).toContain('another browser');
});

test.each([
  ['Chrome on a Mac', `${mac} ${chrome}`, 0],
  ['Edge on a Mac', `${mac} ${chrome} Edg/150.0.0.0`, 0],
  ['Chrome on Windows', `Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome}`, 10],
  ['Chrome on Android', `Mozilla/5.0 (Linux; Android 16; K) ${chrome}`, 5],
  ['Firefox on Linux', 'Mozilla/5.0 (X11; Linux x86_64; rv:150.0) Gecko/20100101 Firefox/150.0', 0],
  ['Web on Linux', `Mozilla/5.0 (X11; Linux x86_64) ${webkit} Version/26.0 Safari/605.1.15`, 0],
])('%s: no word of Safari or Apple', (_, userAgent, maxTouchPoints) => {
  const words = Object.values(losesKeyWords({ userAgent, maxTouchPoints })).join(' ');
  expect(words).toContain('another browser');
  expect(words).not.toMatch(/Safari|Apple|iPhone/u);
});
