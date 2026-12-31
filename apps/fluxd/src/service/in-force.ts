import { releaseVersion } from '../release/release-version.ts';

// A version that is installed, with the lowest Node it runs on.
export interface InstalledVersion {
  readonly version: string;
  readonly node: string;
}

// What the file `in-force` in the program's folder says. The starter reads it too, so its shape never
// changes: a word, a version and, for the first two, the lowest Node. Other lines may come later.
export interface InForce {
  readonly current?: InstalledVersion | undefined;
  // The one that `fluxd update --back` goes to.
  readonly before?: InstalledVersion | undefined;
  // The highest that this box ever had, also after it went back.
  readonly highest?: string;
}

const isNode = (text: string | undefined): text is string =>
  text !== undefined && /^\d+\.\d+\.\d+$/u.test(text);

const read = (text: string): InForce => {
  const lines = new Map(
    text.split('\n').map((line) => {
      const [word = '', version = '', node] = line.trim().split(/\s+/u);
      return [word, { version, node }] as const;
    }),
  );
  const versionOf = (word: string): string | undefined => {
    const version = lines.get(word)?.version ?? '';
    return releaseVersion.read(version) === undefined ? undefined : version;
  };
  const installed = (word: string): InstalledVersion | undefined => {
    const version = versionOf(word);
    const node = lines.get(word)?.node;
    return version === undefined || !isNode(node) ? undefined : { version, node };
  };
  const [current, before, highest] = [
    installed('current'),
    installed('before'),
    versionOf('highest'),
  ];
  return {
    ...(current && { current }),
    ...(before && { before }),
    ...(highest !== undefined && { highest }),
  };
};

const known = new Set(['current', 'before', 'highest']);

// The text with this in it. Lines that are not known here stay as they are, as a later version may have
// written them.
const change = (
  text: string,
  { current, before, highest }: InForce & { readonly current: InstalledVersion },
): string => {
  const lineOf = (word: string, one: InstalledVersion | undefined): string[] =>
    one === undefined ? [] : [`${word} ${one.version} ${one.node}`];
  const others = text
    .split('\n')
    .filter((line) => line.trim() !== '' && !known.has(line.trim().split(/\s+/u)[0] ?? ''));
  const lines = [
    ...lineOf('current', current),
    ...lineOf('before', before),
    ...(highest === undefined ? [] : [`highest ${highest}`]),
    ...others,
  ];
  return lines.map((line) => `${line}\n`).join('');
};

export const inForce: { read: typeof read; change: typeof change } = { read, change };
