import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

// The SHA-256 of every file in these folders, a line for each as `shasum` writes it, so that two
// builds can be compared by eye or by `diff`. The names are those seen from `root`.
export const hashesOf = (root: string, folders: readonly string[]): string =>
  folders
    .flatMap((folder) =>
      readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
        .filter((file) => file.isFile())
        .map((file) => join(file.parentPath, file.name)),
    )
    .map((file) => ({
      name: relative(root, file).replaceAll('\\', '/'),
      bytes: readFileSync(file),
    }))
    .toSorted((a, b) => (a.name < b.name ? -1 : 1))
    .map(({ name, bytes }) => `${createHash('sha256').update(bytes).digest('hex')}  ${name}`)
    .join('\n');
