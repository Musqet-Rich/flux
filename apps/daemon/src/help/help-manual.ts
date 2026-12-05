import { version } from '../version.ts';
import type { ManualSection } from './manual.ts';
import { manual } from './manual.ts';
import { whatsNew } from './whats-new.ts';
import { whatsNewNotes } from './whats-new-notes.ts';

// The manual every help surface looks up (`flux help`, `flux_help`, the Help Agent through it):
// the bundled sections plus a "What's new" topic built from whats-new.ts for the running version
// (ADR 0050), so the topic list names it wherever the manual's topics are listed.
export const helpManual: ManualSection[] = [...manual, whatsNewNotes.topic(version, whatsNew)];
