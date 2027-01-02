import assert from 'node:assert/strict';
import { existsSync, lstatSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { systemdHere } from './test/systemd-here.ts';
import { typedLine } from './test/typed-line-on-linux.ts';
import { yesAtTerminal } from './test/yes-at-terminal.ts';

// The line that a person types, as `install-macos.test.ts` has it, with the real systemd.

const { file, wants, pidOf, succeeds } = systemdHere;
const { program, link } = typedLine;

const isGone = (): void => {
  // The links themselves, as what they lead to is gone in any case.
  for (const path of [file, wants, program, link]) {
    assert.equal(lstatSync(path, { throwIfNoEntry: false }), undefined, path);
  }
};

await test('install.sh installs it, systemd runs it, and it can be removed', async (t) => {
  const { data, type, installed } = await typedLine.forTest(t);
  assert.match(await type(), /fluxd 3\.0\.0-rc\.1 is installed and runs as a service\./u);
  assert.equal(readlinkSync(link), join(program, 'fluxd'));
  const first = await pidOf(installed);
  // It is there already, and the one that runs goes on.
  assert.match(await type(), /is installed already\. Nothing was changed\./u);
  assert.equal(await pidOf(installed), first);
  succeeds(installed, 'service', 'remove');
  assert.ok(existsSync(join(data, 'key')));

  succeeds(installed, 'service', 'install');
  const last = await pidOf(installed);
  const removed = succeeds(installed, 'remove');
  assert.match(removed, /^fluxd is removed\.\nThe box is still in [^]*loginctl disable-linger/u);
  isGone();
  assert.equal(existsSync(`/proc/${String(last)}`), false, 'it has ended');
  assert.ok(existsSync(join(data, 'key')));
});

await test('fluxd remove --with-data takes the service and the box', async (t) => {
  const { data, env, type, installed } = await typedLine.forTest(t);
  await type();
  await pidOf(installed);
  assert.ok(existsSync(join(data, 'key')));
  const { code, said } = await yesAtTerminal(`'${link}' remove --with-data`, env);
  assert.equal(code, 0, said);
  isGone();
  assert.equal(existsSync(join(data, 'key')), false, said);
});
