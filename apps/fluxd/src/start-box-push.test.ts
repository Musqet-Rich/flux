import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { checkApp } from '../test/check-app.ts';
import { pretendBrowser } from '../test/pretend-browser.ts';
import { pushService, toService } from '../test/push-service.ts';
import { runs } from '../test/runs.ts';
import { wholeBox } from '../test/whole-box.ts';
import { scriptedAgent } from './agent/scripted-agent.ts';

const fails = scriptedAgent(() => [
  { do: 'end-turn', as: { how: 'failed', why: 'other', reason: 'no luck' } },
]);

test('an app signs up over its line, and is told once it is gone that a session needs it', async () => {
  const [whole, service, browser] = [await wholeBox(), await pushService(), pretendBrowser()];
  // It goes on by itself, so that the test does not have to wait for what is due.
  let time = Date.UTC(2026, 11, 1);
  const now = (): number => {
    time += 2000;
    return time;
  };
  const box = await whole.start({ ...runs(fails), now, pushParts: toService(service.port) });
  const app = await checkApp(whole);
  const [answer] = await app.ask('push.key', {});
  const { p256dh, auth } = browser;
  const target = {
    key: String(answer?.key),
    endpoint: 'https://push.example.net/one',
    p256dh,
    auth,
  };
  expect(await app.ask('push.target', { target })).toEqual([{}]);
  const session = await app.begin('Mend the gate');
  app.close();
  await service.until(1);
  await box.close();
  expect(service.got.map(({ body }) => browser.read(body))).toMatchObject([
    { text: 'Its last turn failed.', session },
  ]);
  expect(existsSync(join(whole.folder, 'push.db'))).toBe(true);
  expect(whole.said).toEqual([]);
}, 60_000);
