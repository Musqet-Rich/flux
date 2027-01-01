import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const tests = join(import.meta.dirname, '..');

// The file of this name in `e2e/test`, and all that it loads from there.
const withLoaded = (name: string, known: Set<string>): Set<string> => {
  if (known.has(name)) return known;
  known.add(name);
  const text = readFileSync(join(tests, name), 'utf8');
  for (const [, loaded = ''] of text.matchAll(/ from '\.\/([^']+)';$/gmu))
    withLoaded(loaded, known);
  return known;
};

// What the scripted agent consists of, each by its path and its name.
export const filesOfAgent = (): [string, string][] =>
  [...withLoaded('scripted-claude.ts', new Set())].map((name) => [join(tests, name), name]);
