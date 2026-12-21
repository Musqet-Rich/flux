import { expect, test } from 'vitest';

import { manualOutline } from './manual-outline.ts';

test('cuts the title, the intro and one part per ## heading', () => {
  const text =
    '# The manual\n\nIntro line.\n\n## Overview\n\nA.\n\n### Detail\n\nB.\n\n## Roles\n\nC.\n';
  expect(manualOutline.outline(text)).toEqual({
    title: 'The manual',
    intro: 'Intro line.',
    parts: [
      { id: 'manual-overview', title: 'Overview', body: 'A.\n\n### Detail\n\nB.' },
      { id: 'manual-roles', title: 'Roles', body: 'C.' },
    ],
  });
});

test('a heading inside a fenced block stays code, the fence being the renderer’s', () => {
  const text = '## Run\n\n```sh\n## not a heading\n```\n\n~~~\n## Tilde\n~~~\n';
  const parts = manualOutline.outline(text).parts;
  expect(parts.map((p) => p.title)).toEqual(['Run', 'Tilde']);
  expect(parts[0]?.body).toBe('```sh\n## not a heading\n```\n\n~~~');
});

test('a closing run of # needs a space before it, and code ticks leave a title', () => {
  const text = '## Using C#\n## Closed ##\n## The `flux` command\n';
  expect(manualOutline.outline(text).parts.map((p) => p.title)).toEqual([
    'Using C#',
    'Closed',
    'The flux command',
  ]);
});

test('ids are slugs made unique, and a title with no letters still gets one', () => {
  const text = '## Changes in 2.0\n## Changes in 2.0\n## ???\n';
  expect(manualOutline.outline(text).parts.map((p) => p.id)).toEqual([
    'manual-changes-in-2-0',
    'manual-changes-in-2-0-2',
    'manual-section',
  ]);
});

test('text with no headings is all intro, with no title', () => {
  expect(manualOutline.outline('Just text.\n# Late title')).toEqual({
    title: null,
    intro: 'Just text.\n# Late title',
    parts: [],
  });
});
