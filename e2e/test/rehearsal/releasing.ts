import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import { emptyFolder } from '../empty-folder.ts';
import { type Certificate, makeCertificate } from './certificate.ts';
import { pretendGh } from './pretend-gh.ts';
import { type PretendGitHub, pretendGitHub } from './pretend-github.ts';
import { makeVersions, type Versions } from './versions.ts';

export interface World {
  readonly folder: string;
  readonly certificate: Certificate;
  readonly github: PretendGitHub;
  readonly versions: Versions;
  // Those with which `gh` is the pretend one, and all of them.
  readonly variables: Readonly<Record<string, string>>;
  readonly env: NodeJS.ProcessEnv;
}

// A pretend GitHub and a repo with the versions of one rehearsal, all of it gone after the test.
const begin = async (t: TestContext): Promise<World> => {
  const folder = await emptyFolder(t);
  const certificate = makeCertificate(folder);
  const github = await pretendGitHub(t, folder, certificate);
  const variables = pretendGh.make(folder, github.kept);
  const env = { ...process.env, ...variables };
  pretendGh.checkIt(env);
  return {
    folder,
    certificate,
    github,
    versions: makeVersions(folder, github.address),
    variables,
    env,
  };
};

// The lines of the job that makes the draft, as they stand in the workflow.
const draftLines = (checkout: string): string => {
  const text = readFileSync(join(checkout, '.github/workflows/release.yml'), 'utf8');
  const job = text.slice(text.indexOf('\n  draft:\n'), text.indexOf('\n  image:\n'));
  const [, lines = ''] = /\n {8}run: \|\n((?: {10}.*\n)+)/u.exec(job) ?? [];
  return lines.replaceAll(/^ {10}/gmu, '');
};

// The job `build`. Gives the job `draft`, which can be run more than once.
const runWorkflow = (
  { folder, versions, env }: World,
  tag: string,
  commit: string,
): (() => { status: number | null; said: string }) => {
  const checkout = versions.clone(tag);
  const work = join(folder, crypto.randomUUID());
  mkdirSync(work);
  const prepare = join(checkout, 'scripts/release/prepare-release.ts');
  execFileSync(process.execPath, [prepare, tag, join(work, 'release')], { stdio: 'pipe' });
  return () => {
    const { status, stdout, stderr } = spawnSync('bash', ['-e', '-c', draftLines(checkout)], {
      cwd: work,
      encoding: 'utf8',
      env: { ...env, GH_REPO: 'Musqet-Rich/flux', GITHUB_REF_NAME: tag, GITHUB_SHA: commit },
    });
    return { status, said: `${stdout}${stderr}` };
  };
};

export const releasing = { begin, runWorkflow };
