import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import { leaveNothing } from './leave-nothing.ts';
import type { Answer, Talk } from './talk.ts';
import { talk } from './talk.ts';

export interface Browser {
  // Asks a tab something, in the words of the DevTools protocol.
  ask: (method: string, params?: object) => Promise<Answer>;
  // Waits for the tab to say this, and gives what it says with it once `isIt`.
  hears: Talk['hears'];
  // Is told each time that the tab says this.
  follow: Talk['follow'];
  // What went wrong in the page until now, by what its console says.
  errors: readonly string[];
  // Whether it is used with a finger.
  isTouched: boolean;
  // The folder that its downloads go to, gone after the test.
  downloads: string;
  // Puts a line beside the result of the test, whether it passes or not.
  note: (text: string) => void;
}

// A window beside the others, one of nearly the whole screen, and a phone.
const sizes = {
  usual: { width: 1200, height: 900, mobile: false },
  wide: { width: 1400, height: 900, mobile: false },
  phone: { width: 390, height: 800, mobile: true },
};
export type Size = keyof typeof sizes;

// Where the installed Chrome is. A runner of GitHub has it too.
const places = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
];

const flags = [
  '--headless=new',
  // It listens on no port, and is told what to do by what it is given as files 3 and 4.
  '--remote-debugging-pipe',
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

// The installed Chrome with one empty tab, and with a profile that is gone after the test. `trusts` is the
// hash of a certificate of this machine that it takes too.
export const startBrowser = async (
  t: TestContext,
  size: Size = 'usual',
  trusts?: string,
): Promise<Browser> => {
  const place = places.find((one) => existsSync(one));
  assert.ok(place !== undefined, 'there is no Google Chrome on this machine');
  const profile = await mkdtemp(join(tmpdir(), 'flux3-chrome-'));
  const trust = trusts === undefined ? [] : [`--ignore-certificate-errors-spki-list=${trusts}`];
  const chrome = spawn(place, [...flags, ...trust, `--user-data-dir=${profile}`], {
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
  const { askIn, hears, follow } = talk(chrome.stdio, gone);
  const downloads = join(profile, 'downloads');
  const allowed = { behavior: 'allow', downloadPath: downloads, eventsEnabled: true };
  await askIn({}, 'Browser.setDownloadBehavior', allowed);
  const { targetId } = await askIn({}, 'Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await askIn({}, 'Target.attachToTarget', { targetId, flatten: true });
  const ask: Browser['ask'] = (method, params) => askIn({ sessionId }, method, params);
  const errors: string[] = [];
  follow('Runtime.exceptionThrown', ({ exceptionDetails: { text, exception } = { text: '' } }) => {
    errors.push(`${text} ${exception?.description ?? ''}`);
  });
  follow('Runtime.consoleAPICalled', ({ type, args = [] }) => {
    if (type !== 'error' && type !== 'assert') return;
    errors.push(args.map(({ value, description }) => description ?? String(value)).join(' '));
  });
  // What the browser itself says there, such as a file that is not there.
  follow('Log.entryAdded', ({ entry }) => {
    if (entry?.level === 'error') errors.push(`${entry.text} ${entry.url ?? ''}`);
  });
  await ask('Runtime.enable');
  await ask('Log.enable');
  const shape = sizes[size];
  await ask('Emulation.setDeviceMetricsOverride', { ...shape, deviceScaleFactor: 1 });
  await ask('Emulation.setTouchEmulationEnabled', { enabled: shape.mobile });
  const note: Browser['note'] = (text) => {
    t.diagnostic(text);
  };
  return { ask, hears, follow, errors, isTouched: shape.mobile, downloads, note };
};
