import { semver } from '@flux/protocol';

import type { ManualSection } from './manual.ts';
import type { WhatsNewSection } from './whats-new.ts';

// The three readings of the what's-new source (whats-new.ts, ADR 0050): the `flux_help` topic,
// the short note appended to the message after a self-update, and the section the release
// workflow puts at the top of a release's notes. `Unreleased` is never shown as a version: it is
// on main, not in a release.

// Released versions the topic shows: the running one and a few before it.
const TOPIC_VERSIONS = 4;
// Bullets the note after an update carries before it points to `flux_help`.
const NOTE_BULLETS = 5;

const released = (sections: readonly WhatsNewSection[]): WhatsNewSection[] =>
  sections.filter((section) => semver.isValid(section.version));

const list = (bullets: readonly string[]): string => bullets.map((b) => `- ${b}`).join('\n');

// A dev build (`0.0.0-dev`) sorts below every release, so it has nothing to show.
const topic = (current: string, sections: readonly WhatsNewSection[]): ManualSection => {
  const shown = released(sections)
    .filter((section) => !semver.isNewer(section.version, current))
    .slice(0, TOPIC_VERSIONS);
  const body =
    shown.length === 0
      ? `This is ${current}. No notes are recorded for it yet.`
      : [
          `This is ${current}. What changed, newest first:`,
          ...shown.map((section) => `v${section.version}\n${list(section.bullets)}`),
        ].join('\n\n');
  return {
    title: "What's new",
    keywords: ['new', 'changes', 'changelog', 'release notes', 'latest', 'version'],
    body,
  };
};

// The sections after `from` up to `to`, newest first, as one capped note; undefined when there are
// none (an unknown `from` says nothing rather than everything).
const since = (
  from: string | null,
  to: string,
  sections: readonly WhatsNewSection[],
): string | undefined => {
  const bullets = released(sections)
    .filter((s) => (from === null ? s.version === to : semver.isNewer(s.version, from)))
    .filter((s) => !semver.isNewer(s.version, to))
    .flatMap((s) => s.bullets);
  if (bullets.length === 0) return undefined;
  const more = bullets.length - NOTE_BULLETS;
  return [
    `New in ${to}:`,
    list(bullets.slice(0, NOTE_BULLETS)),
    ...(more > 0 ? [`And ${more} more: call flux_help with "what's new".`] : []),
  ].join('\n');
};

// The release notes' human summary for exactly `version`, or null when it has no section.
const release = (version: string, sections: readonly WhatsNewSection[]): string | null => {
  const section = sections.find((s) => s.version === version);
  return section === undefined || section.bullets.length === 0
    ? null
    : `## What's new\n\n${list(section.bullets)}\n`;
};

export const whatsNewNotes: {
  topic: typeof topic;
  since: typeof since;
  release: typeof release;
} = { topic, since, release };
