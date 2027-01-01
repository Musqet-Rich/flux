// What a kind is known by: the end of a name, behind its last dot. Where there is no drawing for a
// language or a format, it has the nearest broader one.
const ends = [
  ['ts', 'ts mts cts'],
  ['tsx', 'tsx'],
  ['js', 'js mjs cjs'],
  ['jsx', 'jsx'],
  ['css', 'css scss sass less'],
  ['html', 'html htm xhtml'],
  ['vue', 'vue'],
  ['py', 'py pyi pyw'],
  ['rs', 'rs'],
  ['c', 'c h'],
  ['cpp', 'cpp cc cxx hpp hh hxx'],
  ['cSharp', 'cs'],
  ['sql', 'sql'],
  ['md', 'md mdx markdown'],
  ['svg', 'svg'],
  ['png', 'png'],
  ['jpg', 'jpg jpeg'],
  ['pdf', 'pdf'],
  ['doc', 'doc docx odt rtf pages'],
  ['xls', 'xls xlsx xlsm ods numbers'],
  ['ppt', 'ppt pptx odp'],
  ['csv', 'csv tsv'],
  ['zip', 'zip'],
  ['txt', 'txt'],
  ['ini', 'ini'],
  ['lock', 'lock lockb lockfile'],
  [
    'code',
    'json jsonc json5 jsonl ndjson xml go swift java kt kts scala groovy gradle rb php sh bash zsh fish ' +
      'ps1 bat cmd lua pl r dart ex exs erl hs clj zig nim m mm svelte astro graphql gql proto tf ' +
      'ipynb patch diff mk cmake',
  ],
  ['image', 'gif webp avif heic heif bmp ico icns tif tiff psd'],
  ['audio', 'mp3 wav ogg oga m4a flac aac opus aiff mid'],
  ['video', 'mp4 m4v mov webm mkv avi mpg mpeg'],
  ['archive', 'tar gz tgz bz2 tbz xz txz zst 7z rar jar iso dmg'],
  ['text', 'log rst adoc tex srt vtt'],
  ['settings', 'yaml yml toml conf cfg config properties env plist'],
] as const;

// And by the whole of a name, or what is before its first dot, as in `Dockerfile.dev`.
const wholes = [
  [
    'code',
    'dockerfile containerfile makefile gnumakefile justfile rakefile gemfile procfile vagrantfile ' +
      'jenkinsfile cmakelists.txt',
  ],
  [
    'text',
    'readme license licence copying notice authors contributors changelog codeowners todo version',
  ],
  ['lock', 'package-lock.json npm-shrinkwrap.json pnpm-lock.yaml go.sum package.resolved'],
] as const;

export type FileKind = (typeof ends)[number][0] | 'plain' | 'folder' | 'open';

// A map and not an object, which would know a file called `constructor`.
const table = (kinds: readonly (readonly [FileKind, string])[]): ReadonlyMap<string, FileKind> =>
  new Map(kinds.flatMap(([kind, names]) => names.split(' ').map((name) => [name, kind] as const)));
const byEnd = table(ends);
const byWhole = table(wholes);

// Which drawing a file has, by its name or path alone: it is not opened for that.
export const fileKind = (path: string): FileKind => {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  const isHidden = name.startsWith('.');
  const dot = name.lastIndexOf('.');
  return (
    byWhole.get(name) ??
    (dot > 0 ? byEnd.get(name.slice(dot + 1)) : undefined) ??
    // Such as `.gitignore` and `.env.local`.
    (isHidden ? 'settings' : byWhole.get(name.split('.', 1)[0] ?? '')) ??
    'plain'
  );
};
