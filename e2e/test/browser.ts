import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Duplex } from 'node:stream';
import type { TestContext } from 'node:test';

import { leaveNothing } from './leave-nothing.ts';

// What is read of the answers.
interface Answer {
  targetId?: string;
  sessionId?: string;
  result?: { value?: string };
  exceptionDetails?: object;
}

export interface Browser {
  // Asks a tab something, in the words of the DevTools protocol.
  ask: (method: string, params?: object) => Promise<Answer>;
}

interface Heard {
  id?: number;
  result?: Answer;
  error?: { message: string };
}

// Where the installed Chrome is. A runner of GitHub has it too.
const places = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
];

const flags = [
  '--headless=new',
  // It listens on no port, and is told what to do by what it is given as files 3 and 4.
  '--remote-debugging-pipe',
  '--window-size=1200,900',
  '--no-first-run',
  '--no-default-browser-check',
  // It reaches this machine and nothing else, and leaves the keychain of the person alone.
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-sync',
  '--disable-breakpad',
  '--use-mock-keychain',
  '--password-store=basic',
];

// The installed Chrome with one empty tab, and with a profile that is gone after the test.
export const startBrowser = async (t: TestContext): Promise<Browser> => {
  const place = places.find((one) => existsSync(one));
  assert.ok(place !== undefined, 'there is no Google Chrome on this machine');
  const profile = await mkdtemp(join(tmpdir(), 'flux3-chrome-'));
  const chrome = spawn(place, [...flags, `--user-data-dir=${profile}`], {
    stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
  });
  leaveNothing.running(chrome);
  leaveNothing.onDisk(profile);
  const gone = once(chrome, 'exit');
  t.after(async () => {
    chrome.kill('SIGKILL');
    await gone;
    // Its helpers write for a moment longer.
    await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const [, , , to, from] = chrome.stdio;
  assert.ok(to instanceof Duplex && from instanceof Duplex);

  const asked = new Map<number, PromiseWithResolvers<Answer>>();
  void gone.then(() => {
    for (const { reject } of asked.values()) reject(new TypeError('the browser is gone'));
    return null;
  });
  let rest = '';
  from.setEncoding('utf8').on('data', (text: string) => {
    const all = (rest + text).split('\0');
    rest = all.pop() ?? '';
    for (const one of all) {
      const heard = JSON.parse(one) as Heard;
      const { id, result, error } = heard;
      const waits = asked.get(id ?? 0);
      asked.delete(id ?? 0);
      if (error === undefined) waits?.resolve(result ?? {});
      else waits?.reject(new TypeError(error.message));
    }
  });
  let last = 0;
  const askIn = (tab: object, method: string, params: object = {}): Promise<Answer> => {
    last += 1;
    const answer = Promise.withResolvers<Answer>();
    asked.set(last, answer);
    to.write(`${JSON.stringify({ id: last, method, params, ...tab })}\0`);
    return answer.promise;
  };
  const { targetId } = await askIn({}, 'Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await askIn({}, 'Target.attachToTarget', { targetId, flatten: true });
  return { ask: (method, params) => askIn({ sessionId }, method, params) };
};
