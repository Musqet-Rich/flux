import { expect, test } from 'vitest';

import { createRelayApp } from './create-relay-app.ts';

test('/healthz says it is up and which protocol it speaks', async () => {
  const response = await createRelayApp().request('/healthz');
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true, protocol: 3 });
});

test('anything else is a 404', async () => {
  const response = await createRelayApp().request('/nothing');
  expect(response.status).toBe(404);
});
