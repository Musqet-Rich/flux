# 0065: V3 starts clean on its own branch

Status: accepted, 2026-12-28. Supersedes 0004 for V3.

## Context

V3 is a rebuild. Boxes form a network, each writes its own log and copies the others', and the app is React. Six design documents settle it. Almost no V2 file fits that unchanged, and V2 code left in place would have to be kept green while it is replaced piece by piece.

V2 is in daily use and stays so until V3 can take over.

## Decision

1. **A branch, `v3`, with V2 removed from it.** V3 lands there in small pull requests. `main` stays V2 and gets fixes only. Neither is merged into the other while V3 is built.
2. **V2 is a source to read, not a base.** A file is taken over only when it fits, on purpose, and the pull request says so.
3. **What carries over** is the way of working: the toolchain, the strict TypeScript, lint and format settings, the hooks and CI checks, exact pins and the ledger (0010). Of the earlier ADRs these still hold: 0002 and 0035 (Node, 24.11 or later), 0009 (hand-written guards), 0011 (Hono), 0043 (tools called directly), and the role names Director, Lead and Builder (0063 § 1). The rest are history. Where one disagrees with a design document, the document wins.
4. **React instead of Vue.** The app starts as plain TypeScript until React's packages are in the ledger.
5. **Nothing is shared with a V2 on the same machine.** V3's data folder is `~/.fluxd` (`FLUXD_DATA` overrides it) and its ports are not V2's (`architecture.md` § Beside V2). V3 never reads V2's data.
6. **Nothing can be published from this branch by accident.** `release.yml` and the scripts it calls are gone from it. A tag runs the workflows of the commit it points at, so a tag here starts none. CI's token can only read. Releasing comes back as a decision of its own, before the first release candidate. That decision is 0069.

## Consequences

1. Every slice starts from a small tree with a quick check.
2. A V2 fix that V3 needs too is written twice.
3. ADR numbers are shared by both branches, so `scripts/adr-next.sh` looks at both.
4. Coming back to `main` at 3.0 replaces its tree. How is decided then.
