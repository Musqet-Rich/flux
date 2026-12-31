// @full-writes
import { expect, test } from 'vitest';

import { checkApp } from '../../test/check-app.ts';
import { echoAgent } from '../../test/echo-agent.ts';
import { fluxdProgram } from '../../test/fluxd-program.ts';
import { gitWorld } from '../../test/git-world.ts';
import { pairAtTerminal } from '../../test/pair-at-terminal.ts';
import { person } from '../../test/people.ts';
import { runs } from '../../test/runs.ts';
import { wholeBox } from '../../test/whole-box.ts';
import { openBox } from '../open-box.ts';

// With the programs, the relay and git as they are.
test('a box is set aside, a new one is paired beside its worktrees, and the old one comes back', async () => {
  const [world, whole] = [await gitWorld(), await wholeBox()];
  const { home, folder, relay, box: old } = whole;
  const web = world.filled('team/web');
  const env = { ...world.env, FLUXD_RELAY: relay.url.origin, FLUXD_REPOS: world.top };
  const first = await whole.start({ env, ...runs(echoAgent) });
  const app = await checkApp(whole);
  const args = {
    agent: 'claude',
    title: 'A title',
    message: { text: 'Hello.' },
    repo: { remote: web.name },
  };
  const asked = await app.command(old.id, 'session.open', args, { needs: ['worktree'] });
  const { session } = (await app.result(asked)).answer as { session: string };
  await app.rest(session, 1);
  const worktree = String((await app.row(session)).state?.folder);
  await first.close();

  const there = await fluxdProgram(home, folder, 'data', 'aside').ended;
  expect(there).toMatchObject({ code: 0, error: '' });
  expect(there.out).toContain(`Set aside in ${folder}.aside-1.`);

  const box = await openBox(folder);
  box.close();
  expect(box.id).not.toBe(old.id);
  const phone = await person();
  const { fluxd, screen } = await pairAtTerminal(relay, whole, box, phone);
  expect(screen).toContain('It is a member now.');
  const later = await checkApp({ ...whole, app: phone, box });
  expect(await later.rows()).toEqual([]);
  const [left] = await later.ask('box.left', {});
  expect(left?.folders.map(({ path }) => path)).toEqual([worktree]);
  world.git(worktree, 'commit', '--quiet', '--allow-empty', '--message=two');
  expect(world.git(worktree, 'log', '--format=%s')).toBe('two\none');
  fluxd.child.kill('SIGTERM');
  expect(await fluxd.ended).toMatchObject({ code: 0, error: '' });

  const back = await fluxdProgram(home, folder, 'data', 'back').ended;
  expect(back).toMatchObject({ code: 0, error: '' });
  expect(back.out).toContain(`What was there until now is set aside in ${folder}.aside-2.`);
  await whole.start({ env, ...runs(echoAgent) });
  const again = await checkApp(whole);
  expect((await again.row(session)).state?.folder).toBe(worktree);
  expect(await again.ask('box.left', {})).toEqual([{ folders: [] }]);
  expect(whole.said).toEqual([]);
}, 90_000);
