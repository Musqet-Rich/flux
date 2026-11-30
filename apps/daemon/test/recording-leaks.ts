import { createHash } from 'node:crypto';

import { recordingPatterns } from './recording-patterns.ts';

// What a recording still leaks after the scrub: home directories, claude.ai connector names,
// email addresses, credential shapes and banned words. A banned word is given as the sha256 of
// its lowercase spelling so the caller need not spell it; a hyphenated pair (`owner-name`) can be
// banned the same way. A leak is reported by kind and line
// only, never by value, so a failing run does not print what it found into a public CI log.

export interface Leak {
  kind: string;
  line: number;
}

const lineAt = (text: string, index: number): number => text.slice(0, index).split('\n').length;

const matchesOf = (
  text: string,
  pattern: RegExp,
  allowed: (m: RegExpExecArray) => boolean,
): number[] => [...text.matchAll(pattern)].filter((m) => !allowed(m)).map((m) => m.index);

const shapeLeaks = (text: string): { kind: string; at: number }[] => {
  const p = recordingPatterns;
  const dashedHome = p.placeholderHome.replaceAll('/', '-');
  const server = (m: RegExpExecArray): boolean => p.connectorPlaceholder.test(m[1] ?? '');
  const tool = (m: RegExpExecArray): boolean =>
    p.connectorPlaceholder.test(m[1] ?? '') && p.toolPlaceholder.test(m[2] ?? '');
  const found: { kind: string; at: number[] }[] = [
    { kind: 'home path', at: matchesOf(text, p.homeSlashed(), (m) => m[0] === p.placeholderHome) },
    { kind: 'home path', at: matchesOf(text, p.homeDashed(), (m) => m[0] === dashedHome) },
    { kind: 'claude.ai connector', at: matchesOf(text, p.connectorServer(), server) },
    { kind: 'claude.ai connector tool', at: matchesOf(text, p.connectorTool(), tool) },
    { kind: 'email address', at: matchesOf(text, p.email(), (m) => m[0] === p.placeholderEmail) },
    { kind: 'token', at: p.tokenShapes().flatMap((shape) => matchesOf(text, shape, () => false)) },
    { kind: 'token', at: matchesOf(text, p.authField(), () => false) },
  ];
  return found.flatMap(({ kind, at }) => at.map((index) => ({ kind, at: index })));
};

const wordLeaks = (text: string, banned: ReadonlySet<string>): { kind: string; at: number }[] => {
  const seen = new Map<string, boolean>();
  const isBanned = (word: string): boolean => {
    let hit = seen.get(word);
    if (hit === undefined) {
      hit = banned.has(createHash('sha256').update(word).digest('hex'));
      seen.set(word, hit);
    }
    return hit;
  };
  const lower = text.toLowerCase();
  // Single runs, and each pair of runs joined by one hyphen (`owner-name`), so a hyphenated
  // phrase can be banned without banning either of its words on its own.
  const runs = [...lower.matchAll(/[a-z0-9]+/gu)].map((m) => ({ at: m.index, word: m[0] }));
  const pairs = [...lower.matchAll(/(?<![a-z0-9])(?=([a-z0-9]+-[a-z0-9]+))/gu)].map((m) => ({
    at: m.index,
    word: m[1] ?? '',
  }));
  return [...runs, ...pairs]
    .filter((r) => isBanned(r.word))
    .map((r) => ({ kind: 'banned word', at: r.at }));
};

export const recordingLeaks = (text: string, banned: ReadonlySet<string>): Leak[] =>
  [...shapeLeaks(text), ...wordLeaks(text, banned)]
    .toSorted((a, b) => a.at - b.at)
    .map(({ kind, at }) => ({ kind, line: lineAt(text, at) }));
