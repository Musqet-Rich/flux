import { readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { expect, test } from 'vitest';

import { checkApp } from '../test/check-app.ts';
import { gitWorld } from '../test/git-world.ts';
import { hereWith } from '../test/here-with.ts';
import { echoAgent } from '../test/echo-agent.ts';
import { wholeBox } from '../test/whole-box.ts';
import type { BoxOptions } from './start-box.ts';

// All of it writes to a real disk, which other programs may keep busy.
const patience = 90_000;

test.each([
  ['the folder one is in', ['.', '/usr/bin', '/bin'], '/usr/bin:/bin'],
  ['the same, left empty', ['', '/usr/bin', '/bin', ''], '/usr/bin:/bin'],
  // An empty one would be that folder again.
  ['nothing else', ['.'], '/usr/bin:/bin'],
])(
  'no program of a repo runs in place of the one of the person, if the PATH names %s',
  async (_, parts, left) => {
    const world = await gitWorld();
    const folder = join(world.top, 'web');
    world.git(world.top, 'init', '--quiet', folder);
    world.git(folder, 'remote', 'add', 'origin', 'ssh://git@127.0.0.1:1/team/web');
    const ran = join(world.home, 'ran');
    writeFileSync(ran, '');
    for (const name of ['ssh', 'sh', 'git', 'gh']) {
      const script = `#!/bin/sh\necho ${name} >> '${ran}'\nexit 1\n`;
      for (const at of [folder, world.top]) writeFileSync(join(at, name), script, { mode: 0o755 });
    }
    const whole = await wholeBox();
    const env = {
      ...world.env,
      PATH: parts.join(delimiter),
      FLUXD_RELAY: whole.relay.url.origin,
      FLUXD_REPOS: world.top,
    };
    const given: unknown[] = [];
    const runs: BoxOptions['runs'] = (_folder, around) => {
      given.push(around['PATH']);
      return Promise.resolve(hereWith(echoAgent));
    };
    await whole.start({ env, runs });
    const app = await checkApp(whole);
    await app.ask('terminal.run', { id: 'a', command: 'echo "$PATH"' });
    const [said] = await app.ask('terminal.read', { id: 'a', from: 0 });
    const repo = { remote: '127.0.0.1/team/web' };
    const message = { text: 'Hello.' };
    const args = { agent: 'claude', title: 'A title', message, repo };
    const id = await app.command(whole.box.id, 'session.open', args, { needs: ['worktree'] });
    const { answer } = await app.result(id);
    const { session } = answer as { session: string };
    // Nobody answers there, so it has asked, and the session waits for the person.
    await app.wait('a note', () => app.entries(session).find(({ kind }) => kind === 'note'));
    expect(readFileSync(ran, 'utf8')).toBe('');
    expect(said?.text).toBe(`${left}\n`);
    expect(given).toEqual([left]);
  },
  patience,
);
