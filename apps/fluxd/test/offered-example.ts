import { releaseVersion } from '../src/release/release-version.ts';
import examples from './fixtures/release/examples.json' with { type: 'json' };
import type { InstallWorld } from './install-world.ts';

export interface Example {
  readonly name: string;
  readonly version: string;
  readonly manifest: string;
  readonly signature: string;
  readonly reads: string;
  readonly spacesAfter?: number;
}

type Says = 'good' | 'refused' | 'no release';

const isRelease = ({ version }: Example): boolean => releaseVersion.read(version) !== undefined;

// Publishes one of the signed examples and types the script of its version. Gives what comes of it. The
// fluxd in them only prints its name, so a good one is refused later than the others: when it is started.
export const offered = async (
  world: InstallWorld,
  example: Example,
  key: string,
): Promise<string> => {
  const at = `/files/${crypto.randomUUID()}`;
  const all = {
    ...examples.files,
    'manifest.json': example.manifest + ' '.repeat(example.spacesAfter ?? 0),
    'manifest.json.sig': example.signature,
  };
  for (const [name, text] of Object.entries(all)) {
    world.github.answer(`${at}/v${example.version}/${name}`, (answer) => answer.end(text));
  }
  const { code, error } = await world.type({
    version: example.version,
    source: { list: '', files: `${world.github.origin}${at}` },
    keys: [key],
  });
  if (code !== 1) return `ended with ${String(code)}`;
  if (error.includes('is not fluxd')) return 'refused';
  if (error.includes('does not start here')) return 'good';
  return isRelease(example) ? error : 'no release';
};

// The installer has a version of its own, and that is always one of a release. Two good ones name a file
// that is not published.
export const shouldBe = (example: Example): Says => {
  if (!isRelease(example)) return 'no release';
  const isWhole = !/later\.mjs|manifest-notes/u.test(example.manifest);
  return example.reads === 'release' && isWhole ? 'good' : 'refused';
};
