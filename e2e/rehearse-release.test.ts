import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';

import { signRelease } from '../scripts/release/sign-release.ts';
import { makeImage } from './test/rehearsal/image.ts';
import { releasing, type World } from './test/rehearsal/releasing.ts';
import { signing } from './test/rehearsal/signing.ts';

// A release from the tag to the page that everybody sees, by the commands of the workflow and of the
// signing, on builds of the commit that is checked out here. Only the keys, the address of GitHub and the
// number are others.

const limit = { timeout: 300_000 };
const version = '3.0.0-rc.901';
const tag = `v${version}`;

const latestOf = ({ github }: World): string =>
  github.stored
    .releases()
    .filter(({ latest }) => latest)
    .map((one) => one.tag_name)
    .join();
const draftsOf = ({ github }: World): string[] =>
  github.stored.releases().flatMap((one) => (one.draft ? [one.tag_name] : []));

await test('from the tag to the page that everybody sees', limit, async (t) => {
  const world = await releasing.begin(t);
  const { github, versions, env } = world;
  const commit = versions.add(version);
  const draft = releasing.runWorkflow(world, tag, commit);

  t.diagnostic('the workflow makes a draft');
  const first = draft();
  assert.equal(first.status, 0, first.said);
  assert.deepEqual(draftsOf(world), [tag], 'the workflow made no draft');

  t.diagnostic('all jobs again stop at the draft, and go through once it is deleted');
  const second = draft();
  assert.equal(second.status, 1);
  assert.match(second.said, /There is a release for v3\.0\.0-rc\.901 already/u);
  execFileSync('gh', ['release', 'delete', tag], { env });
  assert.equal(draft().status, 0);

  t.diagnostic('the image is made and pushed');
  const image = await makeImage(t, world, tag);

  t.diagnostic(
    'a check that failed on the commit stops the signing, also one that is not required',
  );
  const options = signing(t, world, { tag, commit, image });
  const green = github.stored.checks();
  github.stored.writeChecks([...green, { name: 'rehearsal', conclusion: 'failure' }]);
  await assert.rejects(signRelease(options), /These checks have not passed: rehearsal\./u);
  github.stored.writeChecks(green);

  t.diagnostic('it is built again in a new clone, signed and published');
  await signRelease(options);
  assert.match(options.said.join('\n'), /as a prerelease\. The latest release is still v2/u);
  const [one] = github.stored.releases();
  assert.deepEqual([one?.tag_name, one?.draft, one?.prerelease], [tag, false, true]);
  assert.equal(latestOf(world), 'v2.0.4');
  assert.ok((one?.body ?? '').includes(image.image.split('@')[1] ?? 'none'));
  t.diagnostic(`the notes that are public:\n${String(one?.body)}`);

  t.diagnostic('the same command again only looks');
  await signRelease({ ...options, key: () => assert.fail('it asked for the key') });
});
