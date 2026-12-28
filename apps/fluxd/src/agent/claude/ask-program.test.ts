import { expect, test } from 'vitest';

import { askProgram } from './ask-program.ts';

const sh = (script: string, withinMs = 20_000): ReturnType<typeof askProgram> =>
  askProgram('/bin/sh', ['-c', script], { withinMs });

test('what it said is told, and whether it ended well', async () => {
  expect(await sh('echo yes')).toEqual({ output: 'yes\n', ended: true });
  expect(await sh('echo yes; exit 3')).toEqual({ output: 'yes\n', ended: false });
});

test('one that ignores being told to end is not waited for', async () => {
  const before = performance.now();
  const slow = "trap '' TERM; echo started; for i in $(seq 80); do sleep 0.1; done";
  expect(await sh(slow, 2000)).toEqual({ output: 'started\n', ended: false });
  expect(performance.now() - before).toBeLessThan(6000);
}, 15_000);

test.each([
  { program: '/nowhere/program' },
  { program: '/bin/sh', folder: '/nowhere' },
  { program: '/bin/sh', env: { HTTPS_PROXY: 'http://user:hidden\0@proxy.example' } }, // secrets-allow: made up
])('one that cannot be started has said nothing: %j', async ({ program, ...more }) => {
  const asked = askProgram(program, ['-c', 'echo yes'], { withinMs: 20_000, ...more });
  await expect(asked).resolves.toEqual({ output: '', ended: false });
});
