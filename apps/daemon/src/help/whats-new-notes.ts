import { semver } from '@flux/protocol';

import type { ManualSection } from './manual.ts';
import type { WhatsNewSection } from './whats-new.ts';

// Two readings of the what's-new source (whats-new.ts, ADR 0051): the `flux help` topic and the
// short note appended to the message after a self-update. The third, the release notes' section,
// is whats-new-release.ts, kept apart so the release script's plain-Node import stays small.
// `Unreleased` is never shown as a version: it is on main, not in a release.

// Released versions the topic shows: the running one and a few before it.
const TOPIC_VERSIONS = 4;
// Bullets the note after an update carries before it points to `flux help`.
const NOTE_BULLETS = 5;

const released = (sections: readonly WhatsNewSection[]): WhatsNewSection[] =>
  sections.filter((section) => semver.isValid(section.version));

// Where the rest is: the CLI for a person, the manual's last section for an agent with no shell
// (manual-file.ts writes it there).
const moreAt =
  'run `flux help what\'s new` on the box, or read the "What\'s new" section at the end of the Flux manual your role card names.';

const list = (bullets: readonly string[]): string => bullets.map((b) => `- ${b}`).join('\n');

// A dev build (`0.0.0-dev`) sorts below every release, so it has nothing to show.
const topic = (current: string, sections: readonly WhatsNewSection[]): ManualSection => {
  const shown = released(sections)
    .filter((section) => !semver.isNewer(section.version, current))
    .slice(0, TOPIC_VERSIONS);
  const body =
    shown.length === 0
      ? `This is v${current}. No notes are recorded for it yet.`
      : [
          `This is v${current}. What changed, newest first:`,
          ...shown.map((section) => `v${section.version}\n${list(section.bullets)}`),
        ].join('\n\n');
  return {
    title: "What's new",
    keywords: ['new', 'changes', 'changelog', 'release notes', 'latest', 'version'],
    body,
  };
};

// "New in vY" for one section, "New since vX" when the update skipped releases.
const heading = (from: string | null, shown: readonly WhatsNewSection[]): string =>
  from === null || shown.length === 1
    ? `New in v${shown[0]?.version ?? ''}:`
    : `New since v${from}:`;

// The sections after `from` up to `to`, newest first, as one capped note; undefined when there are
// none (an unknown `from` or `to` says nothing rather than everything).
const since = (
  from: string | null,
  to: string,
  sections: readonly WhatsNewSection[],
): string | undefined => {
  if (!semver.isValid(to)) return undefined;
  const shown = released(sections)
    .filter((s) => (from === null ? s.version === to : semver.isNewer(s.version, from)))
    .filter((s) => !semver.isNewer(s.version, to));
  const bullets = shown.flatMap((s) => s.bullets);
  if (bullets.length === 0) return undefined;
  const more = bullets.length - NOTE_BULLETS;
  return [
    heading(from, shown),
    list(bullets.slice(0, NOTE_BULLETS)),
    ...(more > 0 ? [`And ${more} more: ${moreAt}`] : []),
  ].join('\n');
};

export const whatsNewNotes: {
  topic: typeof topic;
  since: typeof since;
} = { topic, since };
