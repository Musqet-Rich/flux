import { expect, test } from 'vitest';

import type { Peer } from './create-device-channels.ts';
import { createSettingsHandlers } from './create-settings-handlers.ts';
import { createSettingsStore } from './create-settings-store.ts';
import type { HandlerContext } from './handler-context.ts';
import { openDatabase } from './open-database.ts';

// ADR 0042 § 20: a threshold that moves re-levels every session at once; any other settings
// change, or a patch naming a threshold at its stored value, leaves the levels alone.

const setup = (chainGate = false) => {
  const settings = createSettingsStore({ db: openDatabase(':memory:'), reposDir: '/r' });
  const relevels: number[] = [];
  const ctx = {
    settings,
    chainGate,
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

// ADR 0042 § 1: `chainAgents` is refused while the chain gate is off, and kept to saved manager
// Agents once it is on.

const marshal = { name: 'marshal', manager: true };
const general = { name: 'general', harness: 'claude' as const, manager: true };

test('with the chain gate off a non-empty chain list is refused and settings.get omits it', async () => {
  const { handlers } = setup();
  await handlers['settings.set']({ agents: [marshal] }, peer);
  await expect(
    handlers['settings.set']({ agents: [marshal, general], chainAgents: ['marshal'] }, peer),
  ).rejects.toMatchObject({ code: 'bad_params' });
  // Refused whole: the Agents in the same patch are not written either.
  expect((await handlers['settings.get']({}, peer)).agents).toEqual([marshal]);
  const result = await handlers['settings.set']({ chainAgents: [] }, peer);
  expect(result).not.toHaveProperty('chainAgents');
  expect(await handlers['settings.get']({}, peer)).not.toHaveProperty('chainAgents');
});

test('with the gate on the list is saved, and drops a manager-off, renamed or deleted Agent', async () => {
  const { handlers } = setup(true);
  const saved = await handlers['settings.set'](
    { agents: [marshal, general, { name: 'plain' }], chainAgents: ['marshal', 'general', 'plain'] },
    peer,
  );
  // `plain` has manager off, so it is dropped rather than refused.
  expect(saved.chainAgents).toEqual(['marshal', 'general']);
  // A device that predates `chain` turns manager off, renames or deletes an Agent.
  const edited = await handlers['settings.set'](
    { agents: [{ name: 'marshal' }, { ...general, name: 'colonel' }] },
    peer,
  );
  expect(edited.chainAgents).toEqual([]);
  expect((await handlers['settings.get']({}, peer)).chainAgents).toEqual([]);
});

test('with the gate on a chain Agent pinned to another harness is refused, saving nothing', async () => {
  const { handlers } = setup(true);
  await handlers['settings.set']({ agents: [marshal], chainAgents: ['marshal'] }, peer);
  await expect(
    handlers['settings.set']({ agents: [{ ...marshal, harness: 'pi' }] }, peer),
  ).rejects.toMatchObject({ code: 'bad_params' });
  const kept = await handlers['settings.get']({}, peer);
  expect(kept).toMatchObject({ agents: [marshal], chainAgents: ['marshal'] });
  // A flux-only patch leaves the list alone.
  await handlers['settings.set']({ flux: { notifyOnAsk: false } }, peer);
  expect((await handlers['settings.get']({}, peer)).chainAgents).toEqual(['marshal']);
});
