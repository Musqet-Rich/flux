# V2's own check of a release

For `src/release/beside-v2.test.ts`: neither product may take the other's release.

- `*.ts.txt`: V2's code as of the tag `v2.0.3`, from `apps/daemon/src/update/` and, for `guards.ts`, `packages/protocol/src/`. Unchanged but for the name, so that no tool here reads it as code of V3.
- `manifest.json.txt`, `manifest.json.sig.txt`: the manifest of V2's release 2.0.3 and its signature, as published.

Never edited by hand.
