import { readFile, realpath, writeFile } from 'node:fs/promises';
import { expect, onTestFinished, test } from 'vitest';

import { type StandInGh, standInGh } from '../../test/stand-in-gh.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { type Github, openGithub } from './open-github.ts';

const one = 'github.com/team/web#1';
const two = 'github.com/other/api.x#22';
const found = JSON.stringify({
  data: { p0: { pullRequest: { state: 'OPEN', title: 'Fix the clock' } }, p1: null },
  errors: [{ type: 'NOT_FOUND', path: ['p1'] }],
});

const github = async (
  script: string,
  env: Readonly<Record<string, string>> = {},
): Promise<{ gh: StandInGh; hub: Github }> => {
  const gh = await standInGh(script);
  const hub = openGithub({ env: { ...env, PATH: gh.path }, home: gh.folder });
  onTestFinished(hub.close);
  return { gh, hub };
};

test('one question is about all of them, wherever they are', async () => {
  const { gh, hub } = await github(`echo '${found}'`);
  await hub.ask([one, two]);
  const asked = gh.asked();
  expect(asked.split('\n').slice(0, 5)).toEqual([
    'api',
    'graphql',
    '--hostname',
    'github.com',
    '-f',
  ]);
  expect(asked).toContain('p0: repository(owner: "team", name: "web") { pullRequest(number: 1)');
  expect(asked).toContain(
    'p1: repository(owner: "other", name: "api.x") { pullRequest(number: 22)',
  );
  expect(asked).not.toContain('p2');
});

test('what it says counts also if it ends as if it failed, as it does if one is gone', async () => {
  const { hub } = await github(`echo '${found}'; echo 'gh: Could not resolve' >&2; exit 1`);
  const answer = await hub.ask([one, two]);
  expect(answer).toMatchObject({
    seen: new Map([[one, expect.objectContaining({ title: 'Fix the clock' })]]),
    refused: new Set([two]),
  });
});

test.each([
  ['nobody is signed in', 'exit 4', 'signed_out'],
  ['the sign-in is over', "echo 'gh: Bad credentials (HTTP 401)' >&2; exit 1", 'signed_out'],
  ['it asks for one', "echo 'To get started, run: gh auth login' >&2; exit 1", 'signed_out'],
  ['it was asked too much', "echo 'gh: API rate limit exceeded' >&2; exit 1", 'limited'],
  ['that is all it says', `echo '{"errors":[{"message":"rate limit"}]}'; exit 1`, 'limited'],
  ['there is no way to GitHub', "echo 'error connecting: words' >&2; exit 1", 'no_answer'],
  [
    'it says nothing of any of them',
    `echo '{"data":{"rateLimit":{"remaining":5},"p0":null},"errors":[{"type":"ODD"}]}'; exit 1`,
    'no_answer',
  ],
  ['it says something odd', "echo '<html>'", 'no_answer'],
])('if %s, only a word of Flux tells of it', async (_, script, why) => {
  const { hub } = await github(script);
  expect(await hub.ask([one])).toBe(why);
});

test('without the program there is nobody to ask, until it is there', async () => {
  const empty = await tempFolder();
  const hub = openGithub({ env: { PATH: empty }, home: empty });
  expect(await hub.ask([one])).toBe('no_program');
  expect(await openGithub({ env: {}, home: empty }).ask([one])).toBe('no_program');
});

test('it runs as the person would run it, but asks nothing and looks for no newer one', async () => {
  const say =
    'echo "$OWN|$GH_PROMPT_DISABLED|$GH_NO_UPDATE_NOTIFIER|$PWD" > "$(dirname "$0")/said"';
  const { gh, hub } = await github(say, { OWN: 'theirs', GH_PROMPT_DISABLED: '' });
  await hub.ask([one]);
  const said = await readFile(`${gh.folder}/said`, 'utf8');
  expect(said).toBe(`theirs|1|1|${await realpath(gh.folder)}\n`);
});

test('closing it ends the one that runs, and no other starts', async () => {
  const { hub } = await github('sleep 1000');
  const slow = hub.ask([one]);
  hub.close();
  expect(await slow).toBe('no_answer');
  expect(await hub.ask([one])).toBe('no_answer');
});

test('one that cannot be started is as good as none', async () => {
  const { gh, hub } = await github('');
  await writeFile(`${gh.folder}/gh`, '#!/not/there\n');
  expect(await hub.ask([one])).toBe('no_program');
});
