import type { TestContext } from 'node:test';

import { startBrowser } from '../browser.ts';
import { openPage, type Page } from '../page.ts';
import { steps } from '../steps.ts';
import { type Computer, startComputer } from './computer.ts';
import { containers } from './containers.ts';
import { freePort } from './free-port.ts';
import { makeImage } from './image.ts';
import { publish } from './publish.ts';
import { releasing, type World } from './releasing.ts';

export interface NewComputer {
  readonly world: World;
  readonly computer: Computer;
  // Pairs a browser with the fluxd that runs there, at the address that both have.
  readonly letIn: () => Promise<Page>;
}

// A first version that is published, its relay behind the proxy, and a computer without fluxd.
export const newComputer = async (t: TestContext, version: string): Promise<NewComputer> => {
  const world = await releasing.begin(t);
  const relay = await publish(t, world, version, { imageOf: (tag) => makeImage(t, world, tag) });
  const net = containers.start(t, world.folder, await freePort());
  await net.relay(relay.image, 'relay');
  net.lead('relay');
  const computer = startComputer(t, world, net);
  return {
    world,
    computer,
    letIn: async () => {
      const page = openPage(await startBrowser(t, 'wide', world.certificate.hash));
      await steps.letInBy(computer.open('fluxd pair'), page);
      return page;
    },
  };
};
