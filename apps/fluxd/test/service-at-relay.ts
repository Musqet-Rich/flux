import type { CheckApp } from '../../../packages/pretend-fluxd/src/checks/check-app.ts';
import { openBox } from '../src/open-box.ts';
import { checkApp } from './check-app.ts';
import type { KeptAlive } from './kept-alive.ts';
import { person } from './people.ts';
import { callBox, realRelay } from './real-relay.ts';
import { type ServiceToUpdate, serviceToUpdate } from './service-to-update.ts';
import { joined } from './whole-box.ts';

export interface ServiceAtRelay extends ServiceToUpdate {
  readonly service: KeptAlive;
  readonly app: CheckApp;
  // The same app again, once the next fluxd is at the relay.
  readonly afterIt: () => Promise<CheckApp>;
}

// A service to update that runs, and an app that it let in.
export const serviceAtRelay = async (): Promise<ServiceAtRelay> => {
  const relay = await realRelay();
  const fluxd = await serviceToUpdate(relay.url.origin);
  const [app, box] = [await person(), await openBox(fluxd.env.FLUXD_DATA)];
  await box.members.add({ key: app.key, type: 'app', name: undefined });
  box.close();
  // Waits for the one that comes to the relay after this.
  const arrival = async (): Promise<() => Promise<CheckApp>> => {
    const caller = await callBox(relay, app, box);
    return async () => {
      await joined(caller);
      caller.close();
      return checkApp({ relay, app, box });
    };
  };
  const first = await arrival();
  const service = await fluxd.start();
  return { ...fluxd, service, app: await first(), afterIt: await arrival() };
};
