import { version } from '../version.ts';
import type { ManualSection } from './manual.ts';
import { manualSections } from './manual-sections.ts';
import { whatsNew } from './whats-new.ts';
import { whatsNewNotes } from './whats-new-notes.ts';

// The manual `flux help` looks up (run-help.ts): the bundled sections plus a "What's new" topic built from whats-new.ts for the running version
// (ADR 0051), so the topic list names it wherever the manual's topics are listed.
export const helpManual: ManualSection[] = [
  ...manualSections,
  whatsNewNotes.topic(version, whatsNew),
];
