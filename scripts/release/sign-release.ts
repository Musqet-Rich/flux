import { createHash, createPublicKey, type KeyObject } from 'node:crypto';

import { signManifest } from '../../apps/fluxd/src/release/sign-manifest.ts';
import { verifyRelease } from '../../apps/fluxd/src/release/verify-release.ts';
import { BuildError } from '../build-error.ts';
import { againstGitHub, type Files, type Tagged } from './against-github.ts';
import type { TaggedBuild } from './build-tagged.ts';
import { checkBuild } from './check-build.ts';
import { lookAtRelease } from './look-at-release.ts';
import { releaseNotes } from './release-notes.ts';

export interface SigningOptions extends Tagged {
  readonly build: () => TaggedBuild;
  // What was written for this version, read before any package could change it.
  readonly text: string;
  // Holds the relay's image at the registry against that build, the one with the tag or with this
  // digest, and gives its name with its digest.
  readonly image: (built: TaggedBuild, digest?: string) => Promise<string>;
  // Asks for the version and gives what was typed.
  readonly askVersion: () => Promise<string>;
  readonly key: () => KeyObject;
  // `trustedKeys`, as PEM. A test gives its own.
  readonly trusted: readonly string[];
  readonly say: (text: string) => void;
  // What to say if this is not the Node that the workflow builds with.
  readonly wrongNode: string | undefined;
}

const signatureName = 'manifest.json.sig';
const readingImage = "Reading the relay's image, all of it.";
const runAgain = 'Run the same command again.';

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const publicHalf = (key: KeyObject | string): string =>
  createPublicKey(key).export({ type: 'spki', format: 'pem' });

const signWith = (manifest: Uint8Array, { key, trusted, say }: SigningOptions): Uint8Array => {
  say(
    'macOS now asks for the password of your keychain. Type it and press "Allow".\n' +
      'Never press "Always Allow": it would not ask again. "Deny" stops here.',
  );
  const given = key();
  const half = publicHalf(given);
  if (!trusted.some((one) => publicHalf(one) === half)) {
    throw new BuildError('That is a key that no box trusts. Nothing was signed.');
  }
  return signManifest(manifest, given);
};

const show = (
  { tagged, files, manifest }: TaggedBuild,
  image: string,
  say: SigningOptions['say'],
): void => {
  const lines = [...files, ['manifest.json', manifest] as const].map(
    ([name, bytes]) => `  ${createHash('sha256').update(bytes).digest('hex')}  ${name}`,
  );
  say(`\nVersion ${tagged.version}\nCommit  ${tagged.commit}\n${lines.join('\n')}\n`);
  say(`The draft has exactly these files, and this image is made of the same build:\n  ${image}`);
};

const buildHere = (options: SigningOptions): TaggedBuild => {
  options.say('Building the same commit here.');
  const built = options.build();
  checkBuild(built, options);
  return built;
};

// What the draft has. An upload that was cut off can leave a file there that cannot be loaded. The
// line that deletes it would harm a release that somebody has published by now, so that is said.
const loadDraft = ({ github, tag }: SigningOptions): Files => {
  try {
    return github.load(tag);
  } catch (error) {
    throw new BuildError(
      `${messageOf(error)}\n${tag} was a draft a moment ago. ${runAgain} If it stops here each time, ` +
        'an upload may have been cut off. Then delete that file, but only if it is still a draft:\n' +
        `  gh release delete-asset ${tag} ${signatureName} --repo github.com/Musqet-Rich/flux`,
    );
  }
};

// The signature is there afterwards: that of a run that was cut off, if it is good, or a new one.
const signDraft = (
  options: SigningOptions,
  { tagged, manifest }: TaggedBuild,
  earlier: Uint8Array | undefined,
): Uint8Array => {
  const { github, tag, trusted } = options;
  const isGood = (signature: Uint8Array): boolean =>
    verifyRelease({ manifest, signature, version: tagged.version, keys: trusted }).ok;
  if (earlier !== undefined && isGood(earlier)) return earlier;
  const signature = signWith(manifest, options);
  if (!isGood(signature)) throw new BuildError('The signature is not good.');
  // Once more, as the prompt can have been open for long, and an upload can take a file away.
  againstGitHub.checkCommit(options);
  againstGitHub.checkDraft(options);
  try {
    github.upload(tag, signatureName, signature, earlier !== undefined);
  } catch (error) {
    throw new BuildError(
      `${messageOf(error)}\nIt is still a draft, so nothing is public. ${runAgain}`,
    );
  }
  return signature;
};

// Puts the notes into the draft and reads them back. Once it is public they have to be word for word
// what was written here, so if GitHub changes a sign of them, that has to show before.
const describeDraft = (options: SigningOptions, built: TaggedBuild, image: string): void => {
  const { github, tag, commit, text } = options;
  const notes = releaseNotes.write(commit, image, built, text);
  let found: string;
  try {
    github.describe(tag, { title: `Flux ${built.tagged.version}`, notes });
    found = github.notes(tag);
  } catch (error) {
    throw new BuildError(
      `${messageOf(error)}\nThe notes are not known to be in the draft. This run has published nothing. ${runAgain}`,
    );
  }
  if (found === notes) return;
  const [there, here] = [found.split('\n'), notes.split('\n')];
  const at = here.findIndex((line, index) => line !== there[index]);
  const line = at === -1 ? here.length : at;
  throw new BuildError(
    `GitHub has other notes than those that were written here, from line ${line + 1} on:\n` +
      `  here:   ${here[line] ?? ''}\n  GitHub: ${there[line] ?? ''}\n` +
      `This run has published nothing. ${runAgain}`,
  );
};

// Publishes it. If that is reported as failed it can have been done all the same, so GitHub is asked.
const publish = (options: SigningOptions): void => {
  const { github, tag, say } = options;
  try {
    github.publish(tag);
  } catch (error) {
    const why = messageOf(error);
    let isOut: boolean;
    try {
      isOut = againstGitHub.isPublic(options);
    } catch (second) {
      throw new BuildError(
        `${why}\nIt is not known whether ${tag} is public: ${messageOf(second)}\n${runAgain}`,
      );
    }
    if (!isOut) {
      throw new BuildError(`${why}\nGitHub has it as a draft, so nothing is public. ${runAgain}`);
    }
    say(`${why}\nIt is public all the same.`);
  }
};

// For one that is out, as after a run that was cut off right then.
const lookAgain = async (options: SigningOptions): Promise<void> => {
  const { tag, say } = options;
  say(
    `${tag} is published already. It is only looked at: nothing is changed, and no key is needed.`,
  );
  let built: TaggedBuild;
  try {
    built = buildHere(options);
  } catch (error) {
    throw new BuildError(
      `${messageOf(error)}\n${tag} is public, but it could not be looked at. ${runAgain}`,
    );
  }
  say(readingImage);
  const { latest, image, remark } = await lookAtRelease({ ...options, built });
  say(
    `${tag} is public, and all of it is as it was built here. The latest release is ${latest}.\nThe relay: ${image}`,
  );
  if (remark !== undefined) say(remark);
};

const checkBefore = (options: SigningOptions): void => {
  const { github, commit } = options;
  againstGitHub.checkCommit(options);
  if (!github.isOnV3(commit)) throw new BuildError(`${commit} is not on v3.`);
  const bad = github.badChecks(commit);
  if (bad.length > 0) throw new BuildError(`These checks have not passed: ${bad.join(', ')}.`);
  againstGitHub.checkDraft(options);
};

// Signs the draft of a candidate and publishes it. The key is asked for only once all that GitHub has
// was found to be what this computer built from the commit that the operator typed. Nothing else
// guards against a tag that was moved or a draft that was changed. What is signed is what was built
// here, never what was loaded. It can be run again after a stop at any point: one that is public by
// then is only looked at.
export const signRelease = async (options: SigningOptions): Promise<void> => {
  const { tag, github, say } = options;
  say(`Looking at ${tag} at GitHub.`);
  if (againstGitHub.isPublic(options)) {
    await lookAgain(options);
    return;
  }
  checkBefore(options);
  const latest = againstGitHub.latestOfV2(github);

  const built = buildHere(options);
  const expected = new Map([...built.files, ['manifest.json', built.manifest] as const]);
  const draft = new Map(loadDraft(options));
  const earlier = draft.get(signatureName);
  draft.delete(signatureName);
  const more = options.wrongNode === undefined ? '' : `\n${options.wrongNode}`;
  againstGitHub.compareFiles(expected, draft, more);

  say(readingImage);
  const image = await options.image(built);

  show(built, image, say);
  if ((await options.askVersion()) !== built.tagged.version) {
    throw new BuildError('That is not the version. Nothing was signed.');
  }
  const signature = signDraft(options, built, earlier);

  say('Loading everything back before it goes out.');
  againstGitHub.compareFiles(
    new Map([...expected, [signatureName, signature]]),
    loadDraft(options),
  );
  againstGitHub.checkCommit(options);
  againstGitHub.checkDraft(options);
  // Only once it is known to be a draft still, or this would change the notes of a public one.
  describeDraft(options, built, image);
  publish(options);

  say('It is out. Looking at all of it once more.');
  // This Node has built what the draft had, so it is good enough.
  const seen = await lookAtRelease({ ...options, built, wrongNode: undefined }, image);
  say(
    `${tag} is published as a prerelease. ` +
      (seen.latest === latest
        ? `The latest release is still ${latest}.`
        : `The latest release was ${latest} and is ${seen.latest} now, one of V2 too.`) +
      `\nThe relay: ${image}`,
  );
  if (seen.remark !== undefined) say(seen.remark);
};
