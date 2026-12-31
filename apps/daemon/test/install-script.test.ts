import { spawnSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { signedRelease } from './signed-release.ts';
import { signManifest } from '../src/update/sign-manifest.ts';

// scripts/install.sh from end to end, with a `curl` that serves a folder and the key made for the
// run in the trusted keys' place. Its files are stubs, so no supervisor is set up.

const script = readFileSync(join(import.meta.dirname, '../../../scripts/install.sh'), 'utf8');
const keysBlock = /(?<=<<'TRUSTED_KEYS_PEM'\n)[\s\S]*?(?=TRUSTED_KEYS_PEM\n)/u;

type Assets = Map<string, Uint8Array>;

const rig = (releases: Record<string, Assets>, latest: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'flux-install-test-'));
  const [bin, web, work] = ['bin', 'web', 'work'].map((name) => join(dir, name)) as [
    string,
    string,
    string,
  ];
  for (const folder of [bin, web, work]) mkdirSync(folder);
  writeFileSync(join(web, 'latest'), JSON.stringify({ tag_name: latest }));
  for (const [tag, assets] of Object.entries(releases)) {
    mkdirSync(join(web, tag));
    for (const [name, bytes] of assets) writeFileSync(join(web, tag, name), bytes);
  }
  // The last two parts of the address are the file; `-o` names where it goes, else it is printed.
  const curl = `#!/bin/sh
for a in "$@"; do case "$a" in https://*) url=$a ;; esac; done
while [ $# -gt 0 ]; do [ "$1" = -o ] && out=$2; shift; done
case "$url" in */releases/latest) f=latest ;; *) f=\${url#*/releases/download/} ;; esac
[ -f '${web}'/"$f" ] || exit 22
if [ -n "\${out:-}" ]; then cat '${web}'/"$f" >"$out"; else cat '${web}'/"$f"; fi
`;
  writeFileSync(join(bin, 'curl'), curl);
  chmodSync(join(bin, 'curl'), 0o755);
  symlinkSync(process.execPath, join(bin, 'node'));
  const file = join(dir, 'install.sh');
  writeFileSync(
    file,
    script.replace(keysBlock, () => signedRelease.trusted.join('')),
  );
  const placed = join(dir, 'home/.flux/bin');
  mkdirSync(join(dir, 'home'));
  return {
    run: (env: Record<string, string> = {}) => {
      const done = spawnSync('/bin/sh', [file], {
        env: { PATH: `${bin}:/usr/bin:/bin`, HOME: join(dir, 'home'), TMPDIR: work, ...env },
        encoding: 'utf8',
      });
      return { status: done.status, output: done.stdout + done.stderr };
    },
    placed: (): string[] => (existsSync(placed) ? readdirSync(placed).toSorted() : []),
    left: (): string[] => readdirSync(work),
  };
};

// A refusal: why, and what is on the box after it.
const refusal = (made: ReturnType<typeof rig>, env?: Record<string, string>) => {
  const { status, output } = made.run(env);
  const why = /verify failed: (.*)/u.exec(output)?.[1];
  const said = output.includes('nothing was installed');
  return { status, why, said, placed: made.placed(), left: made.left() };
};
const refused = (why: string) => ({ status: 1, why, said: true, placed: [], left: [] });

test('installs the version asked for, with or without the v, and the latest when none is', () => {
  for (const env of [{ FLUX_VERSION: '2.0.3' }, { FLUX_VERSION: 'v2.0.3' }, {}]) {
    const made = rig({ 'v2.0.3': signedRelease.assets('2.0.3') }, 'v2.0.3');
    const { status, output } = made.run(env);
    expect(output).toContain('verified 2.0.3');
    expect(status).toBe(0);
    expect(made.placed()).toEqual(['flux', 'flux-mcp.mjs', 'flux-pi-extension.mjs', 'index.mjs']);
    expect(made.left()).toEqual([]);
  }
});

test('an older genuine release under the asked tag, or under the latest one, is refused', () => {
  const releases = { 'v2.0.4': signedRelease.assets('2.0.1') };
  const why = 'wrong_version: asked for 2.0.4, the signed release is "2.0.1"';
  expect(refusal(rig(releases, 'v2.0.4'), { FLUX_VERSION: '2.0.4' })).toEqual(refused(why));
  expect(refusal(rig(releases, 'v2.0.4'))).toEqual(refused(why));
});

test('a swapped file, a swapped manifest and an unknown key are refused', () => {
  const swapped = signedRelease.assets('2.0.4', (files) => {
    files.set('index.mjs', signedRelease.enc('other'));
  });
  expect(refusal(rig({ 'v2.0.4': swapped }, 'v2.0.4'))).toEqual(refused('bad_hash'));

  const manifest = signedRelease.assets('2.0.1');
  manifest.set('manifest.json', signedRelease.enc('{"version":"2.0.4","files":[]}'));
  expect(refusal(rig({ 'v2.0.4': manifest }, 'v2.0.4'))).toEqual(refused('bad_signature'));

  const unknown = signedRelease.assets('2.0.4');
  // The files as `assets` makes them, so only the signer differs.
  const inputs = signedRelease.bundle.map((name) => ({
    name,
    bytes: signedRelease.enc(`new ${name}`),
  }));
  const { signature } = signManifest(inputs, '2.0.4', generateKeyPairSync('ed25519').privateKey);
  unknown.set('manifest.json.sig', signedRelease.enc(Buffer.from(signature).toString('base64')));
  expect(refusal(rig({ 'v2.0.4': unknown }, 'v2.0.4'))).toEqual(refused('bad_signature'));
});

test('the script trusts exactly the keys the daemon does', async () => {
  const { trustedKeys } = await import('../src/update/trusted-keys.ts');
  const ours = keysBlock.exec(script)?.[0].match(/-----BEGIN[\s\S]*?-----END PUBLIC KEY-----/gu);
  expect(ours).toEqual(trustedKeys.map((key) => key.trim()));
});
