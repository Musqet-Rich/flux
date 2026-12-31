// Sign a drafted release and publish it (ADR 0021, ADR 0022 § 7, docs/releases.md § Cut a release).
// This is the ONE command the operator runs after CI drafts a release. It builds the tag itself in
// a clean checkout and compares every file and the manifest with the draft; only when all are the
// same does it ask for the OFFLINE private key, sign the manifest bytes it built, upload
// manifest.json.sig, read the draft back, and publish. Any difference stops it. Usage:
//   node scripts/sign-and-publish.mjs <tag> [--key <path-to-pem>]
// Without --key the private key comes from the macOS Keychain item `flux-release-signing`, which
// asks for the keychain password each time; --key reads a PEM file instead, for a spare key.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { defaultRepo } from '../apps/daemon/src/update/default-repo.ts';
import { releaseBuild } from './release-build.mjs';
import { releaseKey } from './release-key.mjs';

const usage = 'usage: node scripts/sign-and-publish.mjs <tag> [--key <path-to-pem>]';
const root = fileURLToPath(new URL('..', import.meta.url));
const signatureName = 'manifest.json.sig';

/** @param {string[]} args */
const gh = (args) => {
  const done = spawnSync('gh', args, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
  if (done.error !== undefined) throw new Error('could not run gh');
  if (done.status !== 0) throw new Error(`gh ${args.slice(0, 2).join(' ')} failed`);
  return done.stdout;
};
// The repository is named on every call, so neither the folder nor GH_REPO chooses another.
const repo = ['--repo', `github.com/${defaultRepo}`];

/** @param {Uint8Array} bytes */
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** @param {string} tag */
const isDraft = (tag) =>
  gh(['release', 'view', tag, ...repo, '--json', 'isDraft', '--jq', '.isDraft']).trim() === 'true';

const differs = 'the release on GitHub differs from the one built here';

/**
 * Downloads every asset of the release and stops unless they are exactly `expected`. A signature
 * from an earlier, unfinished run may be there before this one uploads its own.
 * @param {string} tag
 * @param {string} dir
 * @param {Map<string, Uint8Array>} expected
 */
const compare = (tag, dir, expected) => {
  mkdirSync(dir);
  gh(['release', 'download', tag, ...repo, '--dir', dir]);
  const names = readdirSync(dir).filter((name) => expected.has(name) || name !== signatureName);
  const all = new Set([...expected.keys(), ...names]);
  const wrong = [...all].filter((name) => {
    const bytes = expected.get(name);
    return (
      bytes === undefined || !names.includes(name) || !readFileSync(join(dir, name)).equals(bytes)
    );
  });
  if (wrong.length > 0) {
    throw new Error(`${differs}: ${wrong.join(', ')}`);
  }
};

/**
 * The last look, at what is public now.
 * @param {string} tag
 * @param {string} work
 * @param {Map<string, Buffer>} signed
 */
const checkPublished = (tag, work, signed) => {
  try {
    compare(tag, join(work, 'published'), signed);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    const on = `${tag} ${repo.join(' ')}`;
    const next = why.startsWith(differs)
      ? `Take it back now, then find out why:\n  gh release edit ${on} --draft=true`
      : `Only the last look failed. Compare again, with the hashes above:\n  gh release download ${on} --dir flux-${tag} && shasum -a 256 flux-${tag}/*`;
    throw new Error(`${why}\nIt is public. ${next}`, { cause: error });
  }
};

/**
 * @param {string} tag
 * @param {string | undefined} keyPath
 * @param {string} work
 */
const publish = (tag, keyPath, work) => {
  const version = tag.slice(1);
  const commit = releaseBuild.commitOf(root, tag);
  const pinned = releaseBuild.nodeOf(root, commit);
  if (process.versions.node !== pinned) {
    throw new Error(`${tag} is built with Node ${pinned}, this is ${process.versions.node}`);
  }
  console.log(`1/6 looking at ${tag} on GitHub …`);
  const api = ['api', '--hostname', 'github.com', `repos/${defaultRepo}/commits/tags/${tag}`];
  const there = gh([...api, '--jq', '.sha']).trim();
  if (there !== commit) throw new Error(`${tag} is ${commit} here and ${there} on GitHub`);
  if (!isDraft(tag)) throw new Error(`${tag} is published already`);

  console.log(`2/6 building ${tag} in a clean checkout …`);
  const built = releaseBuild.build({ root, commit, version, work });
  const manifest = built.get('manifest.json');
  if (manifest === undefined) throw new Error('the build wrote no manifest');

  console.log('3/6 comparing the draft with that build …');
  compare(tag, join(work, 'draft'), built);
  console.log(`\n  version ${version}\n  commit  ${commit}`);
  for (const [name, bytes] of built) console.log(`  ${sha256(bytes)}  ${name}`);
  console.log('\nThe draft holds exactly these files.\n');

  console.log('4/6 signing the manifest …');
  if (keyPath === undefined) {
    console.log('macOS now asks for your keychain password. Type it and press "Allow".');
    console.log('Never press "Always Allow": macOS would not ask again. "Deny" stops here.');
  }
  const signature = releaseKey.signWith(manifest, keyPath);
  const sigPath = join(work, signatureName);
  const sigBytes = Buffer.from(`${signature.toString('base64')}\n`);
  writeFileSync(sigPath, sigBytes);

  console.log('5/6 uploading the signature and reading the draft back …');
  gh(['release', 'upload', tag, sigPath, ...repo, '--clobber']);
  const signed = new Map([...built, [signatureName, sigBytes]]);
  compare(tag, join(work, 'signed'), signed);
  if (!isDraft(tag)) throw new Error(`${tag} was published by somebody else meanwhile`);

  console.log(`6/6 publishing ${tag} …`);
  gh(['release', 'edit', tag, ...repo, '--draft=false']);
  console.log(`published ${tag}`);
  checkPublished(tag, work, signed);
  console.log('read back once more: the published files are the ones built here');
};

const main = () => {
  const [tag, flag, keyPath, ...rest] = process.argv.slice(2);
  const keyed = flag === '--key' && keyPath !== undefined && rest.length === 0;
  // Strict, since the tag goes into a path and into every call.
  if (!/^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(tag ?? '') || (flag !== undefined && !keyed)) {
    throw new Error(usage);
  }
  const work = mkdtempSync(join(tmpdir(), 'flux-release-'));
  try {
    publish(tag ?? '', keyPath, work);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
};

try {
  main();
} catch (error) {
  console.error(`sign-and-publish: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
