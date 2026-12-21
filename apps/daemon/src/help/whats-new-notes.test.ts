import { expect, test } from 'vitest';

import { whatsNewNotes } from './whats-new-notes.ts';

// ADR 0051: one source, read three ways.

const sections = [
  { version: 'Unreleased', bullets: ['on main'] },
  { version: '1.8.0', bullets: ['eight a', 'eight b'] },
  { version: '1.7.0', bullets: ['seven a', 'seven b', 'seven c'] },
  { version: '1.6.0', bullets: ['six a', 'six b'] },
  { version: '1.5.0', bullets: ['five'] },
  { version: '1.4.0', bullets: ['four'] },
  { version: '1.3.0', bullets: ['three'] },
];

test('the topic shows the running version and a few before it, never Unreleased', () => {
  const topic = whatsNewNotes.topic('1.7.0', sections);
  expect(topic.title).toBe("What's new");
  expect(topic.body).toContain('This is v1.7.0.');
  expect(topic.body).toContain('v1.7.0\n- seven a\n- seven b\n- seven c');
  expect(topic.body).toContain('v1.4.0\n- four');
  expect(topic.body).not.toContain('eight');
  expect(topic.body).not.toContain('three');
  expect(topic.body).not.toContain('on main');
});

test('a version with no notes says so', () => {
  expect(whatsNewNotes.topic('0.0.0-dev', sections).body).toBe(
    'This is v0.0.0-dev. No notes are recorded for it yet.',
  );
});

test('the note after an update covers the versions after the old one up to the new, capped', () => {
  expect(whatsNewNotes.since('1.5.0', '1.7.0', sections)).toBe(
    'New since v1.5.0:\n- seven a\n- seven b\n- seven c\n- six a\n- six b',
  );
  const capped = whatsNewNotes.since('1.5.0', '1.8.0', sections);
  expect(capped).toContain('- eight a\n- eight b\n- seven a\n- seven b\n- seven c');
  expect(capped).not.toContain('six a');
  expect(capped).toMatch(
    /And 2 more: run `flux help what's new` on the box, or read the "What's new" section at the end of the Flux manual your role card names\.$/u,
  );
});

test('with no old version the note covers only the new one; nothing new says nothing', () => {
  expect(whatsNewNotes.since(null, '1.6.0', sections)).toBe('New in v1.6.0:\n- six a\n- six b');
  expect(whatsNewNotes.since('1.5.0', '1.6.0', sections)).toBe('New in v1.6.0:\n- six a\n- six b');
  expect(whatsNewNotes.since('1.8.0', '1.9.0', sections)).toBeUndefined();
});

test('a new version that is not one says nothing, like an unknown old one', () => {
  expect(whatsNewNotes.since('1.5.0', 'garbage', sections)).toBeUndefined();
  expect(whatsNewNotes.since(null, 'Unreleased', sections)).toBeUndefined();
});
