import { fork } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';

import { tempFolder } from './temp-folder.ts';

const taken = join(import.meta.dirname, 'fixtures', 'v2-release');

// Answers one question after the other.
const program = `
import { createPrivateKey } from 'node:crypto';
import { signManifest } from './sign-manifest.ts';
import { verifyManifest } from './verify-manifest.ts';
process.on('message', ({ sign, verify }) => {
  if (verify !== undefined) process.send(verifyManifest(verify));
  else process.send(signManifest(sign.files, sign.version, createPrivateKey(sign.key)));
});
`;

export interface V2Release {
  readonly manifest: Uint8Array;
  // The 64 bytes, as V2 has them after loading.
  readonly signature: Uint8Array;
}

export interface V2Verifier {
  // What V2's own check says, with these keys, as PEM, in the place of those it trusts.
  readonly verify: (
    release: V2Release,
    files: ReadonlyMap<string, Uint8Array>,
    keys: readonly string[],
  ) => Promise<unknown>;
  readonly sign: (
    files: ReadonlyMap<string, Uint8Array>,
    version: string,
    key: string,
  ) => Promise<V2Release>;
}

// V2's code from `fixtures/v2-release`, laid out in a temp folder as it is in V2. It runs in a Node of
// its own, as it finds its own protocol package there and not V3's. Both go with `onFinished`.
export const v2Verifier = async (onFinished: (end: () => unknown) => void): Promise<V2Verifier> => {
  const folder = await tempFolder(onFinished);
  const protocol = join(folder, 'node_modules', '@flux', 'protocol');
  await mkdir(protocol, { recursive: true });
  // Node takes no types off below node_modules.
  const guards = stripTypeScriptTypes(await readFile(join(taken, 'guards.ts.txt'), 'utf8'));
  await Promise.all([
    writeFile(join(protocol, 'guards.js'), guards),
    writeFile(join(protocol, 'package.json'), '{"type":"module","exports":"./guards.js"}'),
    ...['verify-manifest', 'sign-manifest', 'build-manifest', 'trusted-keys'].map((name) =>
      cp(join(taken, `${name}.ts.txt`), join(folder, `${name}.ts`)),
    ),
    writeFile(join(folder, 'program.ts'), program),
    writeFile(join(folder, 'package.json'), '{"type":"module"}'),
  ]);
  const child = fork(join(folder, 'program.ts'), {
    cwd: folder,
    execArgv: [],
    serialization: 'advanced',
  });
  onFinished(() => child.kill());
  const ask = async (question: object): Promise<unknown> => {
    const answered = once(child, 'message');
    child.send(question);
    const [answer] = (await answered) as [unknown];
    return answer;
  };
  return {
    verify: (release, files, keys) => ask({ verify: { ...release, files, keys } }),
    sign: async (files, version, key) => {
      const named = [...files].map(([name, bytes]) => ({ name, bytes }));
      return (await ask({ sign: { files: named, version, key } })) as V2Release;
    },
  };
};
