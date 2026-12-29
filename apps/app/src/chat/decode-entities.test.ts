import { expect, test } from 'vitest';

import { decodeEntities } from './decode-entities.ts';

test.each([
  ['a &amp; b &lt;c&gt; &quot;d&quot; &#39;e&#x27;', `a & b <c> "d" 'e'`],
  ['&hellip;&mdash;&nbsp;&#x1F600;', '…—\u00A0😀'],
  // Once, and never what came out of it.
  ['&amp;lt;', '&lt;'],
  // Not one, or not one we know.
  [
    'AT&T, a && b, &amp, &nosuch; &#; &constructor;',
    'AT&T, a && b, &amp, &nosuch; &#; &constructor;',
  ],
  ['&#0;&#xD800;&#x110000;&#9999999;', '\uFFFD\uFFFD\uFFFD\uFFFD'],
])('%j', (written, shown) => {
  expect(decodeEntities(written)).toBe(shown);
});
