import assert from 'node:assert/strict';
import { test } from 'node:test';

import { startRelay } from './start-relay.ts';
import type { Browser } from './test/browser.ts';
import { startBrowser } from './test/browser.ts';
import { openPage } from './test/page.ts';

// The built service worker in a real browser, from the built relay. The browser itself hands it the
// message, in place of a push service: nothing here leaves this machine. So this does not show that
// a real push service takes what fluxd sends. Run by `pnpm run e2e`, which builds first.

const session = `${'A'.repeat(22)}-one`;

interface Shown {
  title: string;
  body: string;
  tag: string;
}

const run = async (browser: Browser, expression: string): Promise<unknown> => {
  const { result, exceptionDetails } = await browser.ask('Runtime.evaluate', {
    expression: `(async () => JSON.stringify((${expression}) ?? null))()`,
    awaitPromise: true,
  });
  assert.equal(exceptionDetails, undefined, JSON.stringify(exceptionDetails));
  return JSON.parse(result?.value ?? 'null');
};

const shownNow = async (browser: Browser): Promise<Shown[]> => {
  const all = await run(
    browser,
    `(await (await navigator.serviceWorker.ready).getNotifications())
      .map(({ title, body, tag }) => ({ title, body, tag }))`,
  );
  return all as Shown[];
};

// Hands the worker a message, and gives what is shown once the one with this tag is.
const pushes = async (
  browser: Browser,
  origin: string,
  registrationId: string,
): Promise<(data: string, tag: string) => Promise<Shown[]>> => {
  await browser.ask('BackgroundService.setRecording', {
    shouldRecord: true,
    service: 'notifications',
  });
  await browser.ask('BackgroundService.startObserving', { service: 'notifications' });
  // Nobody may ask for the list before it is displayed: Chrome lets go of a notification that it has
  // written down and not displayed yet.
  return async (data: string, tag: string): Promise<Shown[]> => {
    const displayed = browser.hears(
      'BackgroundService.backgroundServiceEventReceived',
      ({ backgroundServiceEvent: event }) =>
        event?.eventName === 'Notification displayed' && event.instanceId === tag,
    );
    await browser.ask('ServiceWorker.deliverPushMessage', {
      origin,
      registrationId,
      data,
    });
    await displayed;
    return shownNow(browser);
  };
};

await test('what is pushed is shown, once for each session', { timeout: 60_000 }, async (t) => {
  const { address } = await startRelay(t, {});
  const browser = await startBrowser(t);
  await openPage(browser).open(address);
  await browser.ask('Browser.grantPermissions', {
    origin: address,
    permissions: ['notifications'],
  });
  // Chrome has some of its own.
  const isOurs = ({ scopeURL }: { scopeURL: string }): boolean => scopeURL === `${address}/`;
  const registered = browser.hears(
    'ServiceWorker.workerRegistrationUpdated',
    ({ registrations }) => registrations?.some((one) => isOurs(one)) === true,
  );
  await browser.ask('ServiceWorker.enable');
  // As the app does. The policy of the relay has to let it run.
  await run(browser, `(await navigator.serviceWorker.register('/service-worker.js')).scope`);
  await run(browser, `(await navigator.serviceWorker.ready).scope`);
  const registration = (await registered).registrations?.find((one) => isOurs(one));
  assert.ok(registration !== undefined);
  const push = await pushes(browser, address, registration.registrationId);

  const notice = { text: 'It asks you something.', session };
  const [one, two] = [`${session}/1`, `${session}/2`];
  const first = await push(JSON.stringify({ ...notice, title: 'One', tag: one }), one);
  assert.deepEqual(first, [{ title: 'One', body: 'It asks you something.', tag: one }]);

  // The next turn takes the place of the one before.
  await push(JSON.stringify({ ...notice, title: 'Two', tag: two }), two);
  // A browser wants something shown for each, also for what cannot be read.
  const last = await push('no JSON', 'flux');
  assert.deepEqual(last.map(({ title }) => title).toSorted(), ['Flux', 'Two']);
});
