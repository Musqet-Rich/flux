import { onTestFinished, expect, test, vi } from 'vitest';

import { BOX, boxLog } from '../test/box-log.ts';
import { open } from '../test/running-agent.ts';
import { tempFolder } from '../test/temp-folder.ts';
import { scriptedAgent } from './agent/scripted-agent.ts';
import { DiskFullError } from './log/disk-full-error.ts';
import type { Draft, LogStore } from './log/log-store.ts';
import type { OfferedAgents } from './offered-agents.ts';
import type { BoxInfo } from './say-box-info.ts';
import { sayBoxInfo } from './say-box-info.ts';

const setting: Draft = { kind: 'setting', body: { name: 'settle-after', value: 5 } };

const oneRelay = (): string[] => ['http://127.0.0.1:9'];

interface World {
  store: LogStore;
  disk: { isFull: boolean };
  relays: string[];
  warnings: string[];
  say: () => BoxInfo;
  // Of all that was written, in order.
  kinds: () => string[];
  infos: () => unknown[];
}

const world = async (): Promise<World> => {
  const { store } = boxLog(await tempFolder(), () => 1000);
  onTestFinished(store.close);
  const disk = { isFull: false };
  const relays = ['http://127.0.0.1:9'];
  const warnings: string[] = [];
  const written = (): { kind: string; body: unknown }[] =>
    store.after(store.log, 0).map((text) => JSON.parse(text) as { kind: string; body: unknown });
  const limited: LogStore = {
    ...store,
    append: (drafts) => {
      if (disk.isFull) throw new DiskFullError(new Error('made up'));
      return store.append(drafts);
    },
  };
  return {
    store,
    disk,
    relays,
    warnings,
    say: () =>
      sayBoxInfo({
        self: BOX,
        store: limited,
        version: '3.0.0',
        features: ['x'],
        relays: () => relays,
        warn: (sentence) => {
          warnings.push(sentence);
        },
      }),
    kinds: () => written().map(({ kind }) => kind),
    infos: () => written().flatMap(({ kind, body }) => (kind === 'box.info' ? [body] : [])),
  };
};

test('says at once what this box is', async () => {
  const { say, infos } = await world();
  say();
  expect(infos()).toEqual([{ version: '3.0.0', features: ['x'], relays: ['http://127.0.0.1:9'] }]);
});

test('says what its computer is called, also with an address that cannot be told', async () => {
  const { store, infos } = await world();
  const relays = [`https://${'a'.repeat(3000)}.example.com`];
  const options = {
    self: BOX,
    store,
    name: 'harbour',
    version: '3.0.0',
    platform: 'darwin' as const,
    features: [],
    warn: (): void => {},
  };
  sayBoxInfo({ ...options, relays: () => relays });
  expect(infos()).toEqual([{ name: 'harbour', version: '3.0.0', features: [], system: 'mac' }]);
});

test('with a full disk it goes on, and nothing gets into the log before it', async () => {
  const { say, disk, warnings, kinds } = await world();
  disk.isFull = true;
  const { store } = say();
  expect(warnings).toHaveLength(1);
  expect(() => store.append([setting])).toThrow(DiskFullError);
  disk.isFull = false;
  store.append([setting]);
  store.append([setting]);
  expect(kinds()).toEqual(['box.info', 'setting', 'setting']);
});

test('an address that cannot be told keeps nobody from writing, and is said once', async () => {
  const { say, relays, warnings, kinds, infos } = await world();
  relays[0] = `https://${'a'.repeat(3000)}.example.com`;
  const { store } = say();
  store.append([setting]);
  store.append([setting]);
  expect(kinds()).toEqual(['box.info', 'setting', 'setting']);
  expect(infos()).toEqual([{ version: '3.0.0', features: ['x'] }]);
  expect(warnings).toEqual([expect.stringMatching(/^the setting `relays` has an address/u)]);
  relays[0] = 'http://127.0.0.1:10';
  store.append([setting]);
  expect(infos().at(-1)).toMatchObject({ relays: ['http://127.0.0.1:10'] });
});

test('a disk that is full for a moment is not taken for a wrong address', async () => {
  const { store, warnings, infos } = await world();
  const append = vi.fn<LogStore['append']>(store.append);
  append.mockImplementationOnce(() => {
    throw new DiskFullError(new Error('made up'));
  });
  const warn = (sentence: string): void => {
    warnings.push(sentence);
  };
  const box = { self: BOX, version: '3.0.0', features: [], relays: oneRelay, warn };
  sayBoxInfo({ ...box, store: { ...store, append } }).store.append([setting]);
  expect(infos()).toEqual([{ version: '3.0.0', features: [], relays: oneRelay() }]);
  expect(warnings).toEqual([expect.stringMatching(/^what this box is could not be written/u)]);
});

test('says it again when the relays have changed, and not for any other setting', async () => {
  const { say, relays, store, infos } = await world();
  say();
  store.append([setting]);
  await Promise.resolve();
  expect(infos()).toHaveLength(1);
  relays[0] = 'http://127.0.0.1:10';
  store.append([setting]);
  await Promise.resolve();
  expect(infos().at(-1)).toMatchObject({ relays: ['http://127.0.0.1:10'] });
  expect(infos()).toHaveLength(2);
});

test('writes nothing once it is closed, also when a setting came just before', async () => {
  const { say, relays, store, infos } = await world();
  const { close } = say();
  relays[0] = 'http://127.0.0.1:10';
  store.append([setting]);
  close();
  await Promise.resolve();
  store.append([setting]);
  await Promise.resolve();
  expect(infos()).toHaveLength(1);
});

const openWith = async (agents: OfferedAgents['agents']): Promise<void> => {
  const here = agents.get('claude');
  if (here) await open(here.agent);
};
const large = { id: 'large', name: 'Large', efforts: ['low'] };

test('says what its agents offer once that is known, and at the next start at once', async () => {
  const { say, infos } = await world();
  const agent = scriptedAgent(() => [], { offers: { models: [large] } });
  const first = say();
  const agents = first.tellOf(new Map([['claude', { agent, ownModel: 'large' }]]));
  await Promise.resolve();
  expect(infos()).toHaveLength(1);
  await openWith(agents);
  await openWith(agents);
  first.close();
  const offered = [{ id: 'claude', own: 'large', pictures: false, models: [large] }];
  expect(infos().slice(1)).toEqual([expect.objectContaining({ agents: offered })]);
  // With one that is gone it says that there is none.
  const second = say();
  expect(infos().at(-1)).toMatchObject({ agents: offered });
  second.tellOf(new Map([['claude', undefined]]));
  await Promise.resolve();
  expect(infos().at(-1)).toMatchObject({ agents: [] });
});

test('an offer that is too long for an entry keeps nobody from writing', async () => {
  const { say, warnings, infos, store } = await world();
  const models = Array.from({ length: 2000 }, (_, at) => ({
    ...large,
    id: `m${String(at)}`,
    about: 'a'.repeat(200),
  }));
  const agent = scriptedAgent(() => [], { offers: { models } });
  const info = say();
  await openWith(info.tellOf(new Map([['claude', { agent, ownModel: 'm0' }]])));
  await Promise.resolve();
  info.store.append([setting]);
  expect(warnings).toEqual([expect.stringMatching(/^what the agents of this box offer/u)]);
  expect(infos().at(-1)).toEqual({ version: '3.0.0', features: ['x'], relays: oneRelay() });
  expect(store.values('setting')).toHaveLength(1);
});
