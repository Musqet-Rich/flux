import type { WhatsNewSection } from './whats-new.ts';

// The release notes' human summary (ADR 0051): the what's-new section of the version being cut, as
// Markdown, or null when it has none (or none with bullets). A prerelease (`X.Y.Z-rc.N`) with no
// section of its own reads `X.Y.Z`'s, else `Unreleased`: it is cut from main before the rename,
// and a section per prerelease would sit in the source for good, listed again under every later
// version's help topic (ADR 0051 § 5). scripts/whats-new.mjs runs it under plain Node, so it
// imports nothing but the source's type.
const prerelease = /^(?<base>\d+\.\d+\.\d+)-[0-9A-Za-z.-]+$/u;

const sectionFor = (
  version: string,
  sections: readonly WhatsNewSection[],
): WhatsNewSection | undefined => {
  const named = (name: string): WhatsNewSection | undefined =>
    sections.find((s) => s.version === name && s.bullets.length > 0);
  const base = prerelease.exec(version)?.groups?.['base'];
  return named(version) ?? (base === undefined ? undefined : (named(base) ?? named('Unreleased')));
};

export const whatsNewRelease = (
  version: string,
  sections: readonly WhatsNewSection[],
): string | null => {
  const section = sectionFor(version, sections);
  return section === undefined
    ? null
    : `## What's new\n\n${section.bullets.map((b) => `- ${b}`).join('\n')}\n`;
};
