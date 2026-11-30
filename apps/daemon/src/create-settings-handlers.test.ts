import { expect, test } from 'vitest';

import type { Peer } from './create-device-channels.ts';
import { createSettingsHandlers } from './create-settings-handlers.ts';
import { createSettingsStore } from './create-settings-store.ts';
import type { HandlerContext } from './handler-context.ts';
import { openDatabase } from './open-database.ts';

// ADR 0042 § 20: a threshold that moves re-levels every session at once; any other settings
// change, or a patch naming a threshold at its stored value, leaves the levels alone.

const setup = () => {
  const settings = createSettingsStore({ db: openDatabase(':memory:'), reposDir: '/r' });
  const relevels: number[] = [];
  const ctx = {
    settings,
    agents: ['claude'],
    env: {},
    harnessConfig: { read: () => Promise.resolve({ claudeMd: '', settingsJson: '' }) },
    context: {
      relevelAll: () => {
        relevels.push(1);
      },
    },
  } as unknown as HandlerContext;
  return { handlers: createSettingsHandlers(ctx), relevels };
};

const peer = {} as Peer;

test('a threshold change re-levels every session; anything else does not', async () => {
  const { handlers, relevels } = setup();
  await handlers['settings.set']({ flux: { notifyOnIdle: false } }, peer);
  await handlers['settings.set']({ flux: { contextHighTokens: 150_000 } }, peer);
  expect(relevels).toEqual([]);
  const result = await handlers['settings.set']({ flux: { contextHighTokens: 200_000 } }, peer);
  expect(result.flux).toMatchObject({ contextHighTokens: 200_000, contextRedTokens: 300_000 });
  await handlers['settings.set']({ flux: { contextRedTokens: 350_000 } }, peer);
  expect(relevels).toHaveLength(2);
  await expect(
    handlers['settings.set']({ flux: { contextRedTokens: 190_000 } }, peer),
  ).rejects.toMatchObject({ code: 'bad_params' });
  expect(relevels).toHaveLength(2);
});
