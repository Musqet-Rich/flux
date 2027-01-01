import { generateKeyPairSync, type KeyObject } from 'node:crypto';

import { makeManifest } from '../../../apps/fluxd/src/release/make-manifest.ts';
import { BuildError } from '../../build-error.ts';
import { type SigningOptions, signRelease } from '../sign-release.ts';
import { pretend, type PretendGitHub } from './pretend-github.ts';

const { tagged, files, toMake } = pretend;

const keyPair = (): { key: KeyObject; trusted: string } => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return { key: privateKey, trusted: publicKey.export({ type: 'spki', format: 'pem' }) };
};

export interface Trial {
  readonly github: PretendGitHub;
  // What it said, and how often it asked for the key.
  readonly said: string[];
  readonly asked: () => number;
  readonly key: KeyObject;
  readonly trusted: string;
  readonly run: (more?: Partial<SigningOptions>) => Promise<void>;
}

// The registry keeps an image under its digest, also when the tag is at a newer one.
const findImage = (stored: readonly string[], digest?: string): Promise<string> => {
  const found =
    digest === undefined ? stored.at(-1) : stored.find((image) => image.endsWith(digest));
  return found === undefined
    ? Promise.reject(new BuildError(`The registry does not have ${digest}.`))
    : Promise.resolve(found);
};

// The signer against a GitHub in memory, with a key made for this trial.
const trial = (): Trial => {
  const github = pretend.github();
  const { key, trusted } = keyPair();
  const first = github.state.image;
  const said: string[] = [];
  let asked = 0;
  return {
    github,
    said,
    asked: () => asked,
    key,
    trusted,
    run: (more = {}) =>
      signRelease({
        tag: `v${tagged.version}`,
        commit: tagged.commit,
        github,
        build: () => ({ tagged, files, manifest: makeManifest(toMake) }),
        text: `What is new in ${tagged.version}.\n\n- One thing.`,
        image: (_, digest) => findImage([first, github.state.image], digest),
        askVersion: () => Promise.resolve(tagged.version),
        key: () => {
          asked += 1;
          return key;
        },
        trusted: [trusted],
        say: (text) => {
          said.push(text);
        },
        wrongNode: undefined,
        ...more,
      }),
  };
};

// What it says of a release that is public: that it is bad, or that nothing is known.
const takeBack =
  /It is public\. Take it back now[^]*gh release edit v3\.0\.0-rc\.1 .*--draft=true/u;
const onlyTheLook = /is public, but it could not be looked at[^]*run the same command again/iu;

// One that is out, as after a first run that was cut off right then.
const published = async (): Promise<Trial> => {
  const one = trial();
  await one.run();
  one.said.splice(0);
  one.github.done.splice(0);
  return one;
};

export const signingTrial = { keyPair, trial, published, takeBack, onlyTheLook };
