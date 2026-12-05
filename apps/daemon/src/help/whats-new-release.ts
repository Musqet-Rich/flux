import type { WhatsNewSection } from './whats-new.ts';

// The release notes' human summary (ADR 0051): the what's-new section of exactly the version being
// cut, as Markdown, or null when it has none (or none with bullets). scripts/whats-new.mjs runs it
// under plain Node, so it imports nothing but the source's type.
export const whatsNewRelease = (
  version: string,
  sections: readonly WhatsNewSection[],
): string | null => {
  const section = sections.find((s) => s.version === version);
  return section === undefined || section.bullets.length === 0
    ? null
    : `## What's new\n\n${section.bullets.map((b) => `- ${b}`).join('\n')}\n`;
};
