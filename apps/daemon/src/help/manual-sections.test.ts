import { expect, test } from 'vitest';

import { helpLookup } from './help-lookup.ts';
import { manualSections } from './manual-sections.ts';

// A heading renamed without its keywords would drop them from `flux help`.
test.each(manualSections)('section $title has search keywords', (entry) => {
  expect(entry.keywords).not.toEqual([]);
});

test('`flux help` finds a section by a keyword its body does not use', () => {
  expect(helpLookup(manualSections, 'upgrade')).toMatch(/^# Updating\n/u);
});
