import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import { buildTagged } from '../../../scripts/release/build-tagged.ts';
import { connectGitHub } from '../../../scripts/release/connect-github.ts';
import type { SigningOptions } from '../../../scripts/release/sign-release.ts';
import { versionNotes } from '../../../scripts/release/version-notes.ts';
import type { RehearsedImage } from './image.ts';
import { pretendGh } from './pretend-gh.ts';
import type { World } from './releasing.ts';

// What the operator's command does once it is past its first lines: those want a terminal and the
// Keychain, and refuse a session. A new clone, another build, and a key that is good for this run alone.
export const signing = (
  t: TestContext,
  { folder, versions, variables }: World,
  { tag, commit, image }: { tag: string; commit: string; image: RehearsedImage },
): SigningOptions & { said: string[] } => {
  const signer = versions.clone(tag);
  const work = join(folder, crypto.randomUUID());
  mkdirSync(work);
  // The signer hands on what this program has.
  const before = { ...process.env };
  // Once for a test, as what is done after it goes from the first to the last.
  if (Object.entries(variables).some(([name, value]) => before[name] !== value)) {
    Object.assign(process.env, variables);
    t.after(() => {
      for (const name of Object.keys(variables)) delete process.env[name];
      Object.assign(process.env, before);
    });
  }
  pretendGh.checkIt(process.env);
  const said: string[] = [];
  return {
    said,
    tag,
    commit,
    github: connectGitHub(work),
    build: () => buildTagged(signer, tag),
    text: versionNotes(signer, tag.slice(1)),
    image: (build, digest) => image.check(signer, build, digest),
    askVersion: () => Promise.resolve(tag.slice(1)),
    key: () => versions.key,
    trusted: [versions.trusted],
    say: (text) => {
      said.push(text);
    },
    wrongNode: undefined,
  };
};
