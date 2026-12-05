import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';

import { createGitService } from './create-git-service.ts';

// The PR poller asks GitHub through the git service's `gh` (ADR 0045): one `gh api graphql`
// with the document as a raw field, so gh never reads it as a file name or a number. `gh` is the
// process boundary, a script first on PATH that logs its arguments and prints an answer.

const fakeGh = `#!/bin/sh
printf '%s\\n' "$@" > "$FLUX_FAKE_GH_LOG"
[ -n "$FLUX_FAKE_GH_FAIL" ] && { echo "$FLUX_FAKE_GH_FAIL" >&2; printf '%s' "$FLUX_FAKE_GH_BODY"; exit 1; }
echo '{"data":{}}'
`;

const missing = join(import.meta.dirname, '../test/fixtures/github/pr-missing.json');
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const setup = async (fail: string, body = '') => {
  const root = await mkdtemp(join(tmpdir(), 'flux-gh-'));
  roots.push(root);
  const bin = join(root, 'bin');
  await mkdir(bin);
  await writeFile(join(bin, 'gh'), fakeGh);
  await chmod(join(bin, 'gh'), 0o755);
  const env = {
    PATH: `${bin}:${process.env['PATH'] ?? ''}`,
    HOME: root,
    FLUX_FAKE_GH_LOG: join(root, 'gh.log'),
    FLUX_FAKE_GH_FAIL: fail,
    FLUX_FAKE_GH_BODY: body,
  };
  return { git: createGitService({ env }), log: () => readFile(join(root, 'gh.log'), 'utf8') };
};

test('runs one gh api graphql with the query as a raw field and returns the body', async () => {
  const { git, log } = await setup('');
  expect(await git.graphql('query { viewer { login } }')).toBe('{"data":{}}\n');
  expect(await log()).toBe('api\ngraphql\n--raw-field\nquery=query { viewer { login } }\n');
});

test("a failing gh is a gh_error carrying gh's message", async () => {
  const { git } = await setup('API rate limit exceeded');
  await expect(git.graphql('query { x }')).rejects.toMatchObject({
    code: 'gh_error',
    message: 'API rate limit exceeded',
  });
});

// gh exits 1 over an answer whose `errors` name one PR of the batch, yet prints the whole answer
// (fixtures/github/pr-missing.meta.json); the poller needs the rest of it.
test('a failing gh that still printed an answer returns the answer', async () => {
  const body = await readFile(missing, 'utf8');
  const { git } = await setup('Could not resolve to a PullRequest', body);
  expect(await git.graphql('query { x }')).toBe(body);
});

test("a failing gh that printed something other than JSON fails with gh's message", async () => {
  const { git } = await setup('HTTP 502: Bad Gateway', '<html>bad gateway</html>');
  await expect(git.graphql('query { x }')).rejects.toMatchObject({
    code: 'gh_error',
    message: expect.stringContaining('HTTP 502'),
  });
});
