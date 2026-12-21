import { expect, test } from 'vitest';

import { createDeviceStore } from './create-device-store.ts';
import { createPushStore } from './create-push-store.ts';
import { createSettingsStore } from './create-settings-store.ts';
import { openDatabase } from './open-database.ts';
import { openNotifier } from './open-notifier.ts';
import type { Services } from './open-services.ts';

// ADR 0061: the push schedule asks the router whether a session is a routed child, so its agent's
// push is logged notPushed (ADR 0042 § 22).
test("the schedule gives a routed child no plain push slot, from the router's answer", async () => {
  const db = openDatabase(':memory:');
  await createDeviceStore({ db }).identity();
  const router = { judge: () => ({ kind: 'flat' }), routedChild: (s: string) => s === 'child' };
  const services = {
    push: createPushStore(db),
    settings: createSettingsStore({ db, reposDir: '/r' }),
    router,
    delivery: { pagesDown: () => false },
  } as unknown as Services;
  const { pushes } = await openNotifier(services, 'mailto:ops@example.com', () => {
    throw new Error('unused');
  });
  expect([pushes.pushSlot('child'), pushes.pushSlot('top')].map((s) => s !== null)).toEqual([
    false,
    true,
  ]);
});
