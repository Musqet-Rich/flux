import { effectScope } from 'vue';
import { afterEach, expect, test, vi } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import type { RouterHistory } from '../router/create-router.ts';
import { createRouter } from '../router/create-router.ts';
import { useShownSession } from './useShownSession.ts';

// ADR 0061 § 4.2: the box no longer reads presence `visible`, so the device tells it only which
// session is shown (ADR 0049), never whether the app is in the foreground.

afterEach(() => {
  vi.restoreAllMocks();
});

test('presence names the shown session and carries no visible', async () => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  const box = await pairedStore([], { 'presence.set': () => ({}) });
  const history: RouterHistory = {
    location: () => ({ pathname: '/s/s1', search: '' }),
    push: () => {},
    replace: () => {},
    listen: () => {},
  };
  const scope = effectScope();
  scope.run(() => {
    useShownSession(box.store, createRouter(history));
  });
  await until(() => box.calls('presence.set').length > 0);
  expect(box.calls('presence.set')).toEqual([{ session: 's1' }]);
  scope.stop();
  box.store.stop();
});
