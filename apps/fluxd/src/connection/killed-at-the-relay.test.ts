// @full-writes
import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, test } from 'vitest';

import { person } from '../../test/people.ts';
import { callBox, realRelay } from '../../test/real-relay.ts';
import { tempFolder } from '../../test/temp-folder.ts';

const program = fileURLToPath(new URL('../../test/box-process.ts', import.meta.url));
const running: ChildProcess[] = [];

afterEach(() => {
  for (const child of running.splice(0)) child.kill('SIGKILL');
});

test('killed while it answers, the box is back for the same app after the next start', async () => {
  const [relay, who, folder] = [await realRelay(), await person(), await tempFolder()];
  const start = async (): Promise<{ child: ChildProcess; id: string; key: string }> => {
    const child = spawn(process.execPath, [program, folder, relay.url.href, who.key], {
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    running.push(child);
    const [said] = (await once(child.stdout, 'data')) as [Buffer];
    return { child, ...(JSON.parse(said.toString()) as { id: string; key: string }) };
  };
  const first = await start();
  const app = await callBox(relay, who, { id: first.id, pair: { publicKey: first.key } });
  const ask = { type: 'req', id: '1', method: 'sessions.list', params: {} };
  await app.greet();
  await app.say(ask);
  expect(await app.read()).toMatchObject({ topic: 'stream' });
  first.child.kill('SIGKILL');
  expect(await app.texts.next()).toBe('host_left');
  const second = await start();
  expect(second.id).toBe(first.id);
  expect(await app.texts.next()).toBe('host_joined');
  // What the first one had still sent.
  await Promise.all(Array.from({ length: app.got.size() }, () => app.got.next()));
  await app.greet();
  await app.say(ask);
  expect(await app.read()).toMatchObject({ topic: 'stream' });
}, 20_000);
