// A path as git gives it: each byte as the letter with its number.
export type PathBytes = string;

const strict = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

const decoded = (bytes: PathBytes): string | undefined => {
  try {
    return strict.decode(Buffer.from(bytes, 'latin1'));
  } catch {
    return undefined;
  }
};

const isOdd = /[\u0080-\u00FF]/gu;
const asWritten = /\\x[89A-F][0-9A-F]/u;

// What git would read as a pattern in a path.
const asItIs = (text: string): string => text.replaceAll(/[*?[\\]/gu, String.raw`\$&`);

// For people, and for the app to ask with. Some disks take names that are not UTF-8.
const text = (bytes: PathBytes): string =>
  decoded(bytes) ??
  bytes.replaceAll(
    isOdd,
    (one) => String.raw`\x` + (one.codePointAt(0) ?? 0).toString(16).toUpperCase(),
  );

// For git, to find exactly this one. A program can be given UTF-8 only, so any byte may stand where
// this has one that is not.
const pattern = (bytes: PathBytes): string => {
  const plain = decoded(bytes);
  return `:(glob)${plain === undefined ? asItIs(bytes).replaceAll(isOdd, '?') : asItIs(plain)}`;
};

// For git, to find what an app calls by this name. It may find more.
const patterns = (named: string): string[] => [
  `:(glob)${asItIs(named)}`,
  ...(asWritten.test(named)
    ? [
        `:(glob)${named
          .split(asWritten)
          .map((part) => asItIs(part))
          .join('?')}`,
      ]
    : []),
];

// The other bytes that `text` can have made this name of, if there are any.
const bytes = (named: string): PathBytes | undefined => {
  const given = named.replaceAll(/\\x(?<two>[89A-F][0-9A-F])/gu, (_, two: string) =>
    String.fromCodePoint(Number.parseInt(two, 16)),
  );
  return given !== named && text(given) === named ? given : undefined;
};

// Whether it stays in the folder it is asked for in.
const isInside = (named: string): boolean =>
  !named.includes('\0') &&
  named.split('/').every((part) => part !== '' && part !== '.' && part !== '..');

export const pathText: {
  utf8: typeof decoded;
  text: typeof text;
  bytes: typeof bytes;
  pattern: typeof pattern;
  patterns: typeof patterns;
  isInside: typeof isInside;
} = { utf8: decoded, text, bytes, pattern, patterns, isInside };
