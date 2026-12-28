# Flux V3

Agents get their own computer; the operator steers and reviews them from a phone or laptop. Three apps (`fluxd` on each box, `relay` on a server, `app` in the browser) and one shared `protocol` package.

This branch, `v3`, holds only V3. V2 is on `main` and gets fixes only (ADR 0065).

Read in this order before changing anything:

1. `docs/engineering.md`: the rules. Toolchain, TypeScript settings, style, testing, the dependency policy, definition of done.
2. `docs/architecture.md`: the parts, how they connect, the default folder and ports.
3. `docs/design/`: the six design documents, which settle how V3 works. Its README says which one holds what.
4. `docs/adr/`: why things are the way they are. Start at 0065; the ones before it are V2's. Do not re-open a decision without a new ADR.

Hard rules, repeated here because they are the ones most often broken:

- No new dependency without following `engineering.md` § Dependencies. If in doubt, stop and ask.
- Never weaken lint, format or tsconfig to make something pass.
- `pnpm run check` must pass before every commit. The hook enforces it; do not bypass it.
- Protocol changes go in `packages/protocol` first, then both ends, in one commit.
- Fixtures are captured from real agent output, never hand-edited.
- V2 may be running on the machine you work on. Never touch its data folder or ports.
