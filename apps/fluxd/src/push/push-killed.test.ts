// @full-writes
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { deskIn } from '../../test/desk-in.ts';
import { person } from '../../test/people.ts';
import { pretendBrowser } from '../../test/pretend-browser.ts';
import { pushService, toService } from '../../test/push-service.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { postPush } from './post-push.ts';

const program = fileURLToPath(new URL('../../test/push-until-killed.ts', import.meta.url));
const { signal } = new AbortController();

// Only one that has left, with nothing on the disk of its answer, comes twice. The phone still shows
// one, as both have one tag.
test.each([
  ['1', 'after', 1],
  ['2', 'before', 1],
  ['2', 'after', 1],
  ['3', 'before', 1],
  ['3', 'after', 1],
  ['4', 'before', 1],
  ['4', 'after', 1],
  ['5', 'before', 2],
  ['5', 'after', 1],
])(
  'killed at write %s, %s it, a phone is told all the same',
  async (which, when, times) => {
    const [service, folder] = [await pushService(), await tempFolder()];
    let time = Date.UTC(2026, 0, 15, 12);
    const now = (): number => time;
    const post = (one: Parameters<typeof postPush>[0]): ReturnType<typeof postPush> =>
      postPush(one, signal, toService(service.port));
    const [phone, browser] = [await person(), pretendBrowser()];
    const before = await deskIn(folder, { now, post });
    await before.box.members.add({ key: phone.key, type: 'app', name: undefined });
    before.targets.makeKey();
    const { p256dh, auth } = browser;
    before.targets.set(phone.id, { endpoint: 'https://push.example.net/one', p256dh, auth });
    before.close();

    const args = [program, folder, String(service.port), String(time), which, when];
    const child = spawn(process.execPath, args, { stdio: 'inherit' });
    await once(child, 'exit');
    expect(child.signalCode).toBe('SIGKILL');

    const { desk, close } = await deskIn(folder, { now, post });
    for (let round = 0; round < 4; round += 1) {
      desk.see();
      time += 2 * 60_000;
      desk.work();
      // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
      await desk.idle();
    }
    close();
    const tags = service.got.map(({ body }) => browser.read(body).tag);
    expect(tags).toHaveLength(times);
    expect(new Set(tags).size).toBe(1);
  },
  60_000,
);
