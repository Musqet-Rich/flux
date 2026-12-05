# 0051: One what's-new source, bundled, read by help, the update message and the release notes

Status: accepted, 2026-12-05. Fills the extra-section seam ADR 0048 § 6 left in the message after a self-update, and adds a step to ADR 0021's release.

## Context

After a self-update the agents on the box are told what was stopped (ADR 0048), but not what changed, and nothing on the box can say what changed: `docs/` does not ship and the release's notes live on GitHub. The release notes themselves are GitHub's generated list of PR titles, written for reviewers. Agents and the operator need a few plain lines per version, and they need them on the box, offline.

## Decision

1. **One source, a TS module in the daemon.** `apps/daemon/src/help/whats-new.ts` holds one section per version, newest first, each a few short bullets on what changed for agents and the operator, in British English with no em-dashes. Changes on main since the last release sit under `Unreleased` at the top. It is a TS module, not Markdown, for the reason `help/manual.ts` is (ADR 0008): the bundler compiles it in with no loader, a source run reads it as it is, and Node's type stripping lets a release script import it directly, so nothing parses it. `whats-new.test.ts` holds it to its rules: `Unreleased` first and once, every other section a version, newest first, no empty section, no em-dash.
2. **Three readings** (`help/whats-new-notes.ts`, and `help/whats-new-release.ts` for the notes, kept apart so the release script imports nothing else). Versions read `vX.Y.Z` in all three.
   - `flux_help` (and `flux help`) gets a "What's new" topic, built at load from the running version: that version's section and the three released before it. It is appended to the manual (`help/help-manual.ts`), so it is in the topic list wherever the manual's topics are listed. `Unreleased` is never shown, and a dev build shows none.
   - The message after a self-update ends with a note of the bullets of every released section after the old version up to the new one, newest first, at most 5, then a line pointing to `flux_help` for the rest. It is headed "New in vY" when it lists one section and "New since vX" (the old version) when the update skipped releases. A marker with no old version gets only the new version's section; nothing new, or a new version that is not one, adds nothing.
   - The release notes open with a `## What's new` section, the bullets of exactly the version being cut, ahead of GitHub's generated list.
3. **Maintaining it.** A PR that changes what an agent or the operator sees adds a bullet under `Unreleased`. Cutting a release renames `Unreleased` to the version in the version-bump commit.
4. **A release with no section fails.** The release workflow runs `scripts/whats-new.mjs <version>` before it builds or drafts anything; with no section for that version it exits non-zero and the release stops. Failing, not warning: a warning in a workflow log nobody reads would ship a release whose update message and help topic say nothing, and the fix (rename the heading, move the tag) is cheap.

5. **A prerelease borrows, it does not get a section** (amended 2026-12-05, #228). The release notes of a prerelease `X.Y.Z-rc.N` take its own section if one exists, else `X.Y.Z`'s, else `Unreleased`, and fail only when none of those has bullets. An rc is cut from main before the rename, so `Unreleased` is what it ships; a section per prerelease would stay in the source and be listed again under every later version's help topic. The box's two readings are unchanged: a prerelease is never offered by self-update, and its help topic lists the releases below it. The release workflow marks a prerelease's draft as one (so `releases/latest` skips it) and pushes the relay image under its version tag only.

## Consequences

- A behaviour change has two places to describe it: its PR and a bullet. The bullet is for the reader on the box, so it is short and says what changed, not how.
- The source ships in the two daemon files that import it (`index.mjs` and `flux-mcp.mjs`), a few KB.
- A box updated across several releases is told only the first 5 bullets; the help topic has the rest of the last four versions, and older ones are on GitHub.
- A tag pushed before the rename fails its release; the operator renames, commits, and moves the tag.
