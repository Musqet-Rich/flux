// Prints the "What's new" section of a release's notes (ADR 0051) from the bundled source,
// apps/daemon/src/help/whats-new.ts, for the version given (a prerelease falls back to its base
// version's section, then Unreleased):
//   node scripts/whats-new.mjs <X.Y.Z[-rc.N]>
// Exits non-zero, saying why, when that version has no section: the release workflow runs it
// before drafting, so a release cannot go out without its what's-new section.
import { whatsNew } from '../apps/daemon/src/help/whats-new.ts';
import { whatsNewRelease } from '../apps/daemon/src/help/whats-new-release.ts';

const [version] = process.argv.slice(2);

if (version === undefined) {
  console.error('usage: node scripts/whats-new.mjs <X.Y.Z[-rc.N]>');
  process.exitCode = 1;
} else {
  const notes = whatsNewRelease(version, whatsNew);
  if (notes === null) {
    const fix = version.includes('-')
      ? `add bullets under Unreleased (docs/releases.md)`
      : `rename Unreleased to ${version} (docs/releases.md)`;
    console.error(
      `no what's-new section for ${version} in apps/daemon/src/help/whats-new.ts: ${fix}`,
    );
    process.exitCode = 1;
  } else {
    process.stdout.write(notes);
  }
}
