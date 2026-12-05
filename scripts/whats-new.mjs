// Prints the "What's new" section of a release's notes (ADR 0050) from the bundled source,
// apps/daemon/src/help/whats-new.ts, for exactly the version given:
//   node scripts/whats-new.mjs <X.Y.Z>
// Exits non-zero, saying why, when that version has no section: the release workflow runs it
// before drafting, so a release cannot go out without its what's-new section.
import { whatsNew } from '../apps/daemon/src/help/whats-new.ts';
import { whatsNewNotes } from '../apps/daemon/src/help/whats-new-notes.ts';

const [version] = process.argv.slice(2);

if (version === undefined) {
  console.error('usage: node scripts/whats-new.mjs <X.Y.Z>');
  process.exitCode = 1;
} else {
  const notes = whatsNewNotes.release(version, whatsNew);
  if (notes === null) {
    console.error(
      `no what's-new section for ${version} in apps/daemon/src/help/whats-new.ts: rename Unreleased to ${version} (docs/releases.md)`,
    );
    process.exitCode = 1;
  } else {
    process.stdout.write(notes);
  }
}
