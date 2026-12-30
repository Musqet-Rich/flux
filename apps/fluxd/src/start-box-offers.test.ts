// @full-writes
import { expect, test } from 'vitest';

import { hereWith } from '../test/here-with.ts';
import { wholeBox } from '../test/whole-box.ts';
import { scriptedAgent } from './agent/scripted-agent.ts';
import { openBox } from './open-box.ts';

test('members are told what its agents let a person choose', async () => {
  const { start, folder } = await wholeBox();
  const large = { id: 'large', name: 'Large', efforts: ['low'] };
  const models = { models: [large] };
  const check = { usable: true, version: '1.0.0', tested: true, offers: models } as const;
  const runs = (): Promise<ReturnType<typeof hereWith>> =>
    Promise.resolve(hereWith(scriptedAgent(() => [], { check })));
  await (await start({ runs })).close();
  const box = await openBox(folder);
  const [info] = box.log.store.values('box.info');
  box.close();
  expect(info?.body.agents).toEqual([{ id: 'claude', own: 'large', pictures: false, ...models }]);
});
