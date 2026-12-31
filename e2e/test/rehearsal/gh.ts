// Stands in for `gh` in a rehearsal, with the calls that our workflow and our signer make. Its GitHub is
// a folder (`pretend-github.ts`), so nothing leaves this machine. What it does not know it refuses.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';

import { pretendGh } from './pretend-gh.ts';
import { type Release, stored } from './stored.ts';

const [folder = '', ...args] = process.argv.slice(2);
const github = stored(folder);
const { origin } = github;

const git = (...words: readonly string[]): string =>
  execFileSync('git', ['--git-dir', origin, ...words], { encoding: 'utf8' }).trim();
const fail = (why: string): never => {
  console.error(`${pretendGh.itself}: ${why}`);
  process.exit(1);
};
const commitOf = (tag: string): string => git('rev-parse', '--verify', `refs/tags/${tag}^{commit}`);

const compare = (commit: string, branch: string): string => {
  if (git('rev-parse', branch) === commit) return 'identical';
  const isBehind = ['merge-base', '--is-ancestor', commit, branch];
  return spawnSync('git', ['--git-dir', origin, ...isBehind]).status === 0 ? 'ahead' : 'diverged';
};

const get = (path: string): unknown => {
  const [, what = ''] = /^repos\/Musqet-Rich\/flux\/([^?]+)/u.exec(path) ?? [];
  const last = what.split('/').at(-1) ?? '';
  const [commit = '', branch = ''] = last.split('...');
  if (what === 'releases') return github.releases();
  if (what === 'releases/latest') return github.releases().find((one) => one.latest);
  if (what.startsWith('releases/tags/')) {
    return github.releases().find((one) => one.tag_name === last && !one.draft);
  }
  if (what.startsWith('commits/tags/')) return { sha: commitOf(last) };
  if (what.startsWith('compare/')) return { status: compare(commit, branch) };
  if (/^commits\/[\da-f]{40}\/check-runs$/u.test(what)) return { check_runs: github.checks() };
  return undefined;
};

const api = (): void => {
  const { values, positionals } = parseArgs({
    args: args.slice(1),
    allowPositionals: true,
    options: {
      hostname: { type: 'string' },
      paginate: { type: 'boolean' },
      jq: { type: 'string', default: '.' },
    },
  });
  const found = get(positionals[0] ?? '') ?? fail(`404 for ${String(positionals[0])}`);
  // `gh` has it built in and gives texts without quotes too.
  const input = JSON.stringify(found);
  process.stdout.write(execFileSync('jq', ['-r', values.jq], { input, encoding: 'utf8' }));
};

// `--draft` stands alone too.
const given = args.slice(2).map((arg) => (arg === '--draft' ? '--draft=true' : arg));
const { values, positionals } = parseArgs({
  args: args[0] === 'release' ? given : [],
  allowPositionals: true,
  options: {
    repo: { type: 'string' },
    draft: { type: 'string' },
    latest: { type: 'string' },
    title: { type: 'string' },
    notes: { type: 'string' },
    dir: { type: 'string' },
    prerelease: { type: 'boolean' },
    clobber: { type: 'boolean' },
    'verify-tag': { type: 'boolean' },
  },
});
const [tag = '', ...files] = positionals;

const put = (paths: readonly string[], isReplacing: boolean): void => {
  mkdirSync(github.assets(tag), { recursive: true });
  for (const path of paths) {
    const to = join(github.assets(tag), basename(path));
    if (existsSync(to) && !isReplacing) fail(`${basename(path)} is there already`);
    copyFileSync(path, to);
  }
};

// GitHub never makes a prerelease the latest. This one does so with whatever is published without
// `--latest=false`, so that a call without it is seen.
const change = (one: Release): Release => {
  const isDraft = values['draft'] === undefined ? one.draft : values['draft'] !== 'false';
  return {
    ...one,
    name: values['title'] ?? one.name,
    body: values['notes'] ?? one.body,
    draft: isDraft,
    prerelease: one.prerelease || values['prerelease'] === true,
    latest: !isDraft && values['latest'] !== 'false',
  };
};

const release = (what: string): void => {
  const all = github.releases();
  const one = all.find(({ tag_name: name }) => name === tag);
  if (values['verify-tag'] === true) commitOf(tag);
  if (what === 'create') {
    if (values['latest'] !== 'false') fail('it would become the latest');
    const empty = { tag_name: tag, name: tag, body: '', draft: false, prerelease: false };
    const address = `https://github.com/pretend/${tag}`;
    github.write([change({ ...empty, latest: false, html_url: address }), ...all]);
    put(files, false);
    return;
  }
  if (one === undefined) return fail(`${tag} has no release`);
  if (what === 'edit') {
    const changed = change(one);
    const others = (it: Release): Release => (changed.latest ? { ...it, latest: false } : it);
    github.write(all.map((it) => (it === one ? changed : others(it))));
  } else if (what === 'upload') put(files, values['clobber'] === true);
  else if (what === 'delete') {
    github.write(all.filter((it) => it !== one));
    rmSync(github.assets(tag), { recursive: true });
  } else if (what === 'download') {
    for (const name of readdirSync(github.assets(tag))) {
      copyFileSync(join(github.assets(tag), name), join(values['dir'] ?? '.', name));
    }
  } else fail(`does not know "release ${what}"`);
};

if (args[0] === '--version') console.log(pretendGh.itself);
else if (args[0] === 'api') api();
else if (args[0] === 'release') release(args[1] ?? '');
else fail(`does not know "${args.join(' ')}"`);
