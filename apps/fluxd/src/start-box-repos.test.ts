import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { checkApp } from '../test/check-app.ts';
import { echoAgent } from '../test/echo-agent.ts';
import { gitWorld } from '../test/git-world.ts';
import { runs } from '../test/runs.ts';
import { wholeBox } from '../test/whole-box.ts';

// All of it writes to a real disk, which other programs may keep busy.
const patience = 90_000;

test(
  'an app opens a session in a repo that the box lacks, and then finds that repo in its list',
  async () => {
    const world = await gitWorld();
    const web = world.filled('team/web');
    const whole = await wholeBox();
    const env = { ...world.env, FLUXD_RELAY: whole.relay.url.origin, FLUXD_REPOS: world.top };
    await whole.start({ env, ...runs(echoAgent) });
    const app = await checkApp(whole);
    expect(await app.ask('box.repos', {})).toEqual([{ repos: [] }]);
    const repo = { remote: web.name };
    const args = { agent: 'claude', title: 'A title', message: { text: 'Hello.' }, repo };
    const id = await app.command(whole.box.id, 'session.open', args, { needs: ['worktree'] });
    const { answer } = await app.result(id);
    const { session } = answer as { session: string };
    await app.rest(session, 1);
    const { state } = await app.row(session);
    const folder = String(state?.folder);
    expect(folder.startsWith(join(whole.folder, 'worktrees'))).toBe(true);
    expect(readFileSync(join(folder, 'file.txt'), 'utf8')).toBe('one');
    const [listed] = await app.ask('box.repos', {});
    expect(listed?.repos).toMatchObject([{ repo: { remote: web.name }, branch: 'main' }]);
    await app.ask('terminal.run', { id: 'a', session, command: 'sleep 1000' });
    const why = 'A command in the terminal still runs in it.';
    expect(await app.ask('worktree.look', { session })).toMatchObject([{ why }]);
    const removal = await app.command(session, 'worktree.remove', {});
    expect(await app.result(removal)).toMatchObject({ state: 'refused', code: 'not_possible' });
    expect(whole.said).toEqual([]);
  },
  patience,
);
