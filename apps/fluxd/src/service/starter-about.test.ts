import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import { type InstalledFluxd, installedFluxd, type Ran } from '../../test/installed-fluxd.ts';

// `fluxd update --back` asks the version before what becomes of the data, and goes back whatever it says.

let fluxd: InstalledFluxd;
beforeEach(async () => {
  fluxd = await installedFluxd();
});

// With a Node that runs it, what that does, and how it answers which version it is.
const backWith = (does: string, isAsked = 'echo "24.11.0 $0"'): Promise<Ran> => {
  const says = `#!/bin/sh\n[ "$1" = -p ] && { ${isAsked}; exit; }\n`;
  fluxd.script(join(fluxd.home, 'bin/node'), `${says}${does}\n`);
  return fluxd.run({ PATH: join(fluxd.home, 'bin') }, 'update', '--back');
};
const inForce = (): string => fluxd.read(join(fluxd.program, 'in-force'));
const first = 'fluxd 3.0.0-rc.1 is in force again, in place of 3.0.0-rc.2.\n';
const last = 'If a fluxd of this program runs, stop it and start it again.\n';
const unknown =
  'fluxd 3.0.0-rc.1 did not say what becomes of the data. If that is of a later format, its next start puts back the box that was set aside, or says why it cannot start. The members of that box are as they were then, so one that was removed since may be in again: fluxd members\n';

test('says what the version before says, which is asked ahead of the switch', async () => {
  const { program } = fluxd;
  const { code, out, error } = await backWith(
    `echo "$*"; /usr/bin/head -n 1 '${program}/in-force'; echo unseen >&2`,
  );
  expect({ code, error }).toEqual({ code: 0, error: '' });
  const asked = `${program}/versions/3.0.0-rc.1/fluxd.mjs update about-back\ncurrent 3.0.0-rc.2 24.11.0\n`;
  expect(out).toBe(`${first}${asked}${last}`);
});

test('says nothing of it if that one has nothing to say', async () => {
  expect(await backWith('exit 0')).toEqual({ code: 0, out: `${first}${last}`, error: '' });
});

test.each([
  ['does not know the question', 'echo what; exit 2'],
  ['crashes', 'echo half; kill -9 $$'],
])('says that it got no answer if that one %s', async (_, does) => {
  expect(await backWith(does)).toEqual({ code: 0, out: `${first}${unknown}${last}`, error: '' });
});

const waitsOnly = (limit: string): void => {
  const text = fluxd.read(fluxd.starter);
  expect(text).toContain('sleep 10 ');
  fluxd.script(fluxd.starter, text.replace('sleep 10 ', `sleep ${limit} `));
};

// Each has a process that would go on for longer than the test may take, and is told by its seconds. The end of
// these is by chance, as another run of this on the same machine has such processes too.
const chance = String(randomInt(1e9));
test.each([
  ['the version before hangs', `61.1${chance}`, `exec /bin/sleep 61.1${chance}`, undefined],
  ['a child of it hangs', `61.2${chance}`, `/bin/sleep 61.2${chance}; echo late`, undefined],
  [
    'a Node hangs that is asked for its version',
    `61.3${chance}`,
    '',
    `exec /bin/sleep 61.3${chance}`,
  ],
  [
    'a child of that Node hangs',
    `61.4${chance}`,
    '',
    `/bin/sleep 61.4${chance}; echo "24.11.0 $0"`,
  ],
])(
  'goes back in time if %s, and leaves nothing running',
  async (_, seconds, does, isAsked) => {
    waitsOnly('0.5');
    const ran = await backWith(does, isAsked);
    expect(ran).toEqual({ code: 0, out: `${first}${unknown}${last}`, error: '' });
    expect(inForce()).toMatch(/^current 3\.0\.0-rc\.1 /u);
    // Only its own line, as the list has whatever else runs on this machine.
    const all = String(execFileSync('ps', ['-ww', '-A', '-o', 'args='])).split('\n');
    expect(all.filter((line) => line.trim() === `/bin/sleep ${seconds}`)).toEqual([]);
  },
  30_000,
);

test('does not wait for what the version before leaves running with its output', async () => {
  const { out } = await backWith('/bin/sleep 62 & echo "$!" >"$HOME/left"; echo "An answer."');
  expect(out).toBe(`${first}An answer.\n${last}`);
  // It still runs, or this throws.
  process.kill(Number(fluxd.read(join(fluxd.home, 'left'))), 'SIGKILL');
}, 30_000);

test('shows no control characters, and no more than a terminal can take', async () => {
  const odd = await backWith(`printf 'Zo\\303\\253 \\033[2J%%s\\r\\n\\177\\000end\\n'`);
  expect(odd.out).toBe(`${first}Zoë [2J%s\nend\n${last}`);
  fluxd.inForce('current 3.0.0-rc.2 24.11.0', 'before 3.0.0-rc.1 24.11.0');
  const { code, out } = await backWith('/usr/bin/yes "a line" | /usr/bin/head -n 300000');
  expect(code).toBe(0);
  expect(out.length).toBeLessThan(101_000);
  expect(out).toContain('\na line\nThere is more, which is not shown here.\nIf a fluxd ');
});

test('leaves no answer behind, and goes back also if it cannot be kept', async () => {
  const names = ['fluxd', 'in-force', 'versions'];
  await backWith('echo "An answer."');
  expect(readdirSync(fluxd.program).toSorted()).toEqual(names);
  fluxd.inForce('current 3.0.0-rc.2 24.11.0', 'before 3.0.0-rc.1 24.11.0');
  fluxd.script(join(fluxd.program, 'about-back.new/in-the-way'), '');
  const { code, out, error } = await backWith('echo "An answer."');
  expect({ code, out, error }).toEqual({ code: 0, out: `${first}${unknown}${last}`, error: '' });
});

test('the answer is kept where only this user can read it, also after a starter that was killed', async () => {
  const kept = join(fluxd.program, 'about-back.new');
  // What that one left, longer than the answer and open to others.
  writeFileSync(kept, 'left behind\n'.repeat(100), { mode: 0o644 });
  // Looked at before anything is in it, and while it is written.
  const look = `/bin/ls -l '${kept}' >>"$HOME/seen"`;
  const { code, out } = await backWith(`echo "An answer."; ${look}`, `${look}; echo "24.11.0 $0"`);
  expect({ code, out }).toEqual({ code: 0, out: `${first}An answer.\n${last}` });
  const seen = fluxd.read(join(fluxd.home, 'seen')).trim().split('\n');
  expect(seen.map((line) => line.slice(0, 10))).toEqual(['-rw-------', '-rw-------']);
  expect(existsSync(kept)).toBe(false);
});
