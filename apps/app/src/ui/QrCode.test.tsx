// @vitest-environment happy-dom
import { pairingLink } from '@flux/protocol';
import { expect, test } from 'vitest';

import { mount } from '../../test/mount.ts';
import { readQr } from '../../test/read-qr.ts';
import { QrCode } from './QrCode.tsx';

const draw = (text: string): Element | null =>
  mount(<QrCode text={text} label="Code" />).querySelector('svg');
const linkAt = (relay: string): string =>
  pairingLink.write({
    relay,
    key: `${'aB3_-xYz9'.repeat(5).slice(0, 42)}A`,
    secret: `${'Zq7-_'.repeat(5).slice(0, 21)}w`,
  });
const readBack = (text: string): string => {
  const svg = draw(text);
  if (svg === null) throw new Error('there is no code');
  return readQr(svg);
};

test('the code reads back to the exact link', () => {
  const links = [
    linkAt('https://relay.example.com'),
    linkAt('http://127.0.0.1:8080'),
    // Long enough for blocks of two lengths, and for the version to be written in the code.
    linkAt(`https://${'a-long-name.'.repeat(6)}example.com:65535`),
  ];
  expect(links.map((link) => readBack(link))).toEqual(links);
});

test('it is dark on light in every theme, and has a name but not the link in words', () => {
  const link = linkAt('https://relay.example.com');
  const svg = draw(link);
  expect(svg?.querySelector('rect')?.getAttribute('fill')).toBe('#fff');
  expect(svg?.querySelector('path')?.getAttribute('fill')).toBe('#000');
  expect(svg?.getAttribute('aria-label')).toBe('Code');
  expect(svg?.outerHTML).not.toContain(link.slice(-22));
});

test('a text that is too long for a code has none', () => {
  expect(draw('x'.repeat(412))).not.toBeNull();
  expect(draw('x'.repeat(413))).toBeNull();
});
