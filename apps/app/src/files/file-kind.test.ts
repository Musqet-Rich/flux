import { expect, test } from 'vitest';

import type { FileKind } from './file-kind.ts';
import { fileKind } from './file-kind.ts';

test.each<[string, FileKind]>([
  ['total.ts', 'ts'],
  ['Page.tsx', 'tsx'],
  ['run.mjs', 'js'],
  ['sheet.scss', 'css'],
  ['main.go', 'code'],
  ['App.swift', 'code'],
  ['package.json', 'code'],
  ['compose.yaml', 'settings'],
  ['photo.JPEG', 'jpg'],
  ['clip.webp', 'image'],
  ['song.flac', 'audio'],
  ['clip.mov', 'video'],
  // In capitals, and in a folder.
  ['README.MD', 'md'],
  ['docs/old.ts/plan.PDF', 'pdf'],
  ['src.ts/notes', 'plain'],
  // Several dots: the last one says it.
  ['a.test.ts', 'ts'],
  ['types.d.ts', 'ts'],
  ['x.tar.gz', 'archive'],
  ['2026.12.29', 'plain'],
  // Without an end.
  ['Dockerfile', 'code'],
  ['Dockerfile.dev', 'code'],
  ['Makefile', 'code'],
  ['LICENSE', 'text'],
  ['README', 'text'],
  ['CMakeLists.txt', 'code'],
  ['ts', 'plain'],
  // Hidden ones.
  ['.env', 'settings'],
  ['.env.local', 'settings'],
  ['.gitignore', 'settings'],
  ['.ts', 'settings'],
  ['.eslintrc.json', 'code'],
  // Lock files, whatever they end in.
  ['yarn.lock', 'lock'],
  ['package-lock.json', 'lock'],
  ['web/pnpm-lock.yaml', 'lock'],
  ['go.sum', 'lock'],
  // A dot at the end, or nothing else.
  ['total.ts.', 'plain'],
  ['total.', 'plain'],
  ['', 'plain'],
  // What every object has is no kind of file.
  ['constructor', 'plain'],
  ['a.constructor', 'plain'],
  ['__proto__', 'plain'],
  ['a.__proto__', 'plain'],
  ['toString', 'plain'],
  ['hasOwnProperty.valueOf', 'plain'],
  // Spaces, other scripts and marks are as good as any.
  ['old plan.md', 'md'],
  ['отчёт.xlsx', 'xls'],
  ['\u202Egnp.ts', 'ts'],
])('%j has the drawing for %s', (name, kind) => {
  expect(fileKind(name)).toBe(kind);
});
