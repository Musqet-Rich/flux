// @vitest-environment happy-dom
import { expect, test } from 'vitest';

import { openPage } from '../../test/OpenPage.tsx';

test.each([
  'It takes your orders and hands the work to Leads',
  'the Builders that it opens do it',
  'An ordinary session is in no team',
  'When your phone rings',
  'has something to tell you at once',
  'is chosen in the settings under “Notifications”',
  'Settling a Lead',
  // As the choices are called where they stand.
  'Nobody, as the Director',
  'Make it the Director',
])('Help says of a team: %s', (words) => {
  const { page } = openPage([], { settings: { page: 'help' } });
  expect(page.querySelector('dialog:not(.new-menu)')).toHaveProperty(
    'textContent',
    expect.stringContaining(words),
  );
});
