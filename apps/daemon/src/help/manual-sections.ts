import type { ManualSection } from './manual.ts';
import { manual } from './manual.ts';

// The manual's `##` sections (manual.ts), in order, for the `flux help` lookup (help-lookup.ts):
// the title is the heading, the body what follows it up to the next one. The text before the first
// heading is the file's preamble, not a topic.
const sections = (markdown: string): ManualSection[] =>
  markdown
    .split(/^## /mu)
    .slice(1)
    .map((chunk) => {
      const end = chunk.indexOf('\n');
      return { title: chunk.slice(0, end).trim(), body: chunk.slice(end + 1).trim() };
    });

export const manualSections: ManualSection[] = sections(manual);
