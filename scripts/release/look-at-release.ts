import { verifyRelease } from '../../apps/fluxd/src/release/verify-release.ts';
import { BuildError } from '../build-error.ts';
import { againstGitHub, type Tagged } from './against-github.ts';
import type { TaggedBuild } from './build-tagged.ts';
import { comparePublicImage } from './compare-public-image.ts';
import { NoAnswer } from './no-answer.ts';
import { releaseNotes } from './release-notes.ts';

export interface PublicRelease extends Tagged {
  readonly built: TaggedBuild;
  // What was written for this version.
  readonly text: string;
  // `trustedKeys`, as PEM. A test gives its own.
  readonly trusted: readonly string[];
  // What to say if this is not the Node that the workflow builds with, and nothing has shown yet
  // that it builds the same.
  readonly wrongNode: string | undefined;
  // Holds the relay's image at the registry against that build, the one with the tag or with this
  // digest, and gives its name with its digest.
  readonly image: (built: TaggedBuild, digest?: string) => Promise<string>;
}

export interface Seen {
  // The latest release, one of V2.
  readonly latest: string;
  // The one that the notes name.
  readonly image: string;
  // What the operator should know, though the release is good.
  readonly remark: string | undefined;
}

const signatureName = 'manifest.json.sig';

const isFault = (error: unknown): error is BuildError =>
  error instanceof BuildError && !(error instanceof NoAnswer);

const checkFiles = ({ github, tag, built, trusted }: PublicRelease): void => {
  const { tagged, files, manifest } = built;
  const found = new Map(github.load(tag));
  const signature = found.get(signatureName);
  found.delete(signatureName);
  againstGitHub.compareFiles(new Map([...files, ['manifest.json', manifest]]), found);
  if (
    signature === undefined ||
    !verifyRelease({ manifest, signature, version: tagged.version, keys: trusted }).ok
  ) {
    throw new BuildError(`There is no ${signatureName} that a box would take.`);
  }
};

// The image that the notes name, if they are word for word what the signer writes.
const checkNotes = (
  { github, tag, commit, built, text }: PublicRelease,
  expected?: string,
): string => {
  const notes = github.notes(tag);
  const image = expected ?? releaseNotes.imageIn(notes);
  if (image === undefined || notes !== releaseNotes.write(commit, image, built, text)) {
    throw new BuildError(
      `The notes of ${tag} were changed, and they name the image to run and the hash of install.sh. They are now:\n${notes}`,
    );
  }
  return image;
};

// Another Node can build other files, so with one of those a difference says nothing about what is
// public.
const checkContent = async (release: PublicRelease, image: string): Promise<string | undefined> => {
  const { built, wrongNode } = release;
  try {
    checkFiles(release);
    return await comparePublicImage((digest) => release.image(built, digest), image);
  } catch (error) {
    if (wrongNode === undefined || !isFault(error)) throw error;
    throw new NoAnswer(`${error.message}\n${wrongNode}`);
  }
};

const check = async (release: PublicRelease, named: string | undefined): Promise<Seen> => {
  const { github, tag } = release;
  againstGitHub.checkCommit(release);
  const [one, ...more] = github.releases(tag);
  if (one?.draft !== false || !one.prerelease || more.length > 0) {
    throw new BuildError(`${tag} is not one published prerelease.`);
  }
  const latest = againstGitHub.latestOfV2(github);
  const image = checkNotes(release, named);
  return { latest, image, remark: await checkContent(release, image) };
};

// Looks at a release that everybody can see, with all of it loaded anew: its notes, its files and
// the relay's image, which is `named` in the notes, if that is known. If something is wrong with it,
// that is said with the line that takes it back. If the look itself fails, nothing is known to be
// wrong, and that is said instead.
export const lookAtRelease = async (release: PublicRelease, named?: string): Promise<Seen> => {
  const { tag } = release;
  try {
    return await check(release, named);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    if (isFault(error)) {
      throw new BuildError(
        `${why}\nIt is public. Take it back now, then find out why:\n` +
          `  gh release edit ${tag} --repo github.com/Musqet-Rich/flux --draft=true`,
      );
    }
    throw new BuildError(
      `${tag} is public, but it could not be looked at to the end: ${why}\n` +
        'Run the same command again: it looks anew, changes nothing, and asks for no key.',
    );
  }
};
