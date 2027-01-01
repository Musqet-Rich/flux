import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import type { TestContext } from 'node:test';
import { test } from 'node:test';

import { aboutService } from './test/beside/about-service.ts';
import type { ServicesOfBoth } from './test/beside/services-of-both.ts';
import { servicesOfBoth } from './test/beside/services-of-both.ts';
import { tellWhy } from './test/beside/tell-why.ts';
import { thrownAwayMac } from './test/beside/thrown-away-mac.ts';
import { type MadeUpBox, madeUpBox } from './test/made-up-box.ts';
import { runningService } from './test/running-service.ts';

// V2 and V3 as services of one person, each installed by its own command, with the real launchd. Whatever
// happens to one of them, the other one runs on: the same process, the same turn. V2's service has one
// name for each user, so on any other machine this would stop the one that somebody uses. So it runs only
// on a Mac of GitHub's that is thrown away afterwards. What the two do in one repo is in
// `beside-v2.test.ts`. Run by `pnpm run e2e:service`.
thrownAwayMac();

const { until } = runningService;

const groupOf = (pid: number): string =>
  execFileSync('/bin/ps', ['-o', 'pgid=', '-p', String(pid)], { encoding: 'utf8' }).trim();
// The name of the service that launchd gave it, or whoever started it.
const serviceOf = (pid: number): string | undefined => {
  const args = ['-E', '-ww', '-o', 'args=', '-p', String(pid)];
  const said = execFileSync('/bin/ps', args, { encoding: 'utf8' });
  return / XPC_SERVICE_NAME=(\S*)/u.exec(said)?.[1];
};

// Each has left a program behind when fluxd is killed. The next fluxd ends its own, and not that of V2.
const crashOfV3 = async ({ v2, v3, v3Does }: ServicesOfBoth): Promise<void> => {
  const ofV2 = await v2.leavesOne();
  const ofV3 = await v3().leavesOne();
  // launchd ends what is still in the group of a service that ended. This one is not, so it is fluxd that
  // ends it.
  assert.notEqual(groupOf(ofV3.pid), groupOf(v3().fluxd()));
  assert.equal(serviceOf(v3().fluxd()), 'me.fluxagent.fluxd');
  assert.equal(serviceOf(ofV3.pid), '0');
  assert.equal(serviceOf(ofV2.pid), 'com.flux.daemon');
  const crash = async (): Promise<void> => {
    await v3().crash();
    await until('fluxd ends what it has left', () => (ofV3.isRunning() ? null : true));
  };
  assert.deepEqual(await v3Does(crash, [ofV2.pid]), []);
  ofV2.end();
};

const acts = async (t: TestContext, box: MadeUpBox): Promise<void> => {
  const begun = performance.now();
  const says = (what: string): void => {
    t.diagnostic(`${String(Math.round((performance.now() - begun) / 1000))} s: ${what}`);
  };
  const both = await servicesOfBoth(t, box);
  const { v2, v3, v2Does, v3Does } = both;
  const v2Since = await aboutService.held('v2');

  says('V2 runs as a service, in the middle of a turn. V3 is installed beside it');
  assert.deepEqual(await v3Does(both.installV3), []);
  says('fluxd is killed');
  await crashOfV3(both);
  says('V3 goes back to the version before');
  assert.deepEqual(await v3Does(() => v3().goBack()), []);
  says('the service of V3 is removed and installed again');
  assert.deepEqual(await v3Does(() => v3().removeAndInstall()), []);
  // The turn that began before V3 was there. Its state was compared each time, and now it can end.
  await v2.finishesTurn();
  const v3Since = await aboutService.held('v3');

  await v3().works('the last job');
  says('the daemon of V2 is killed');
  // Nothing came later either, such as another start.
  assert.deepEqual(await v2Since(), []);
  assert.deepEqual(await v2Does(() => v2.crash()), []);
  says('the service of V2 is removed');
  const uninstall = async (): Promise<void> => {
    await v2.uninstall();
    await until('launchd forgets it', () => (aboutService.printed('v2') === '' ? true : null));
  };
  assert.deepEqual(await v2Does(uninstall), []);
  assert.equal(existsSync(aboutService.fileOf('v2')), false);
  await v3().works('one more job');
  assert.deepEqual(await v3Since(), []);
  says('through');
};

await test('as services, neither ends the other', { timeout: 300_000 }, async (t) => {
  // Its service gets no relay from this.
  const box = await madeUpBox(t, 'http://127.0.0.1:1');
  try {
    await tellWhy.orTell(box.folder, 270_000, () => acts(t, box));
  } finally {
    // Before the folder goes that they run from.
    for (const one of ['v2', 'v3'] as const) {
      aboutService.end(one);
      rmSync(aboutService.fileOf(one), { force: true });
    }
  }
});
