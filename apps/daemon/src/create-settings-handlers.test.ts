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
  const switched: boolean[] = [];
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
    router: {
      switched: (on: boolean) => {
        switched.push(on);
      },
    },
  } as unknown as HandlerContext;
  return { handlers: createSettingsHandlers(ctx), relevels, switched };
};

const peer = {} as Peer;

test('a threshold change re-levels every session; anything else does not', async () => {
  const { handlers, relevels } = setup();
  await handlers['settings.set']({ flux: { notifyOnIdle: false } }, peer);
  await handlers['settings.set']({ flux: { contextHighTokens: 150_000 } }, peer);
  expect(relevels).toEqual([]);
  const result = await handlers['settings.set']({ flux: { contextHighTokens: 180_000 } }, peer);
  expect(result.flux).toMatchObject({
    contextHighTokens: 180_000,
    contextRedTokens: 300_000,
    contextDenyTokens: 200_000,
  });
  await handlers['settings.set']({ flux: { contextRedTokens: 350_000 } }, peer);
  expect(relevels).toHaveLength(2);
  // The deny mark changes no level, so moving it re-levels nothing.
  await handlers['settings.set']({ flux: { contextDenyTokens: 250_000 } }, peer);
  expect(relevels).toHaveLength(2);
  await expect(
    handlers['settings.set']({ flux: { contextRedTokens: 170_000 } }, peer),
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

// ADR 0042 § 15: `routing` is refused and unsent with the gate off; with it on, a change is saved
// and the router told.

test('with the gate off routing is refused and settings.get omits it', async () => {
  const { handlers, switched } = setup();
  await expect(handlers['settings.set']({ flux: { routing: false } }, peer)).rejects.toMatchObject({
    code: 'bad_params',
  });
  expect((await handlers['settings.get']({}, peer)).flux).not.toHaveProperty('routing');
  expect(switched).toEqual([]);
});

test('with the gate on routing is on by default, and a change is saved and switched', async () => {
  const { handlers, switched } = setup(true);
  expect((await handlers['settings.get']({}, peer)).flux.routing).toBe(true);
  const off = await handlers['settings.set']({ flux: { routing: false } }, peer);
  await handlers['settings.set']({ flux: { routing: false, notifyOnAsk: false } }, peer);
  expect([off.flux.routing, switched]).toEqual([false, [false]]);
  const on = await handlers['settings.set']({ flux: { routing: true } }, peer);
  expect([on.flux, switched]).toMatchObject([{ routing: true, notifyOnAsk: false }, [false, true]]);
});

// The ask-tool switch is sent and accepted whatever the chain gate, on until set off.

test('askTool is sent with the gate off, on by default, and a change is saved', async () => {
  const { handlers, switched } = setup();
  expect((await handlers['settings.get']({}, peer)).flux.askTool).toBe(true);
  const off = await handlers['settings.set']({ flux: { askTool: false } }, peer);
  expect(off.flux).toMatchObject({ askTool: false, notifyOnAsk: true });
  await handlers['settings.set']({ flux: { notifyOnIdle: false } }, peer);
  expect((await handlers['settings.get']({}, peer)).flux.askTool).toBe(false);
  const on = await handlers['settings.set']({ flux: { askTool: true } }, peer);
  expect([on.flux.askTool, switched]).toEqual([true, []]);
});
