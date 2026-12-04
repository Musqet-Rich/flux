# 0043: Remove Vite+; pnpm scripts call each tool directly

Status: accepted, 2026-12-04. Partly supersedes 0001 (the Vite+ part only).

## Context

ADR 0001 chose Vite+ (`vp`) as the task runner and umbrella over Vite, Vitest, Oxlint, Oxfmt and tsdown. It stopped being either. `vp run` drove package builds at first, but `vp check` was never used: it reads only `vite.config.ts` blocks rather than `.oxfmtrc.json`/`.oxlintrc.json`, typechecks with tsgolint instead of `tsc`/`vue-tsc`, and runs no tests (0001, Status 2026-08-29 and 2026-11-01). By 1.4.0 no script called `vp` at all and it only pinned versions: builds run `vite build` and `tsdown`, and `pnpm run check` calls each CLI. What was left was the cost: a package kept only so the versions move as a unit, whose own copy of Vitest 5 sees a `vite` aliased to version 1.4.0 and so needed a `peerDependencyRules` allowance under `strictPeerDependencies`, and a stale "`vp check` must pass" rule in `AGENTS.md`.

## Decision

Remove `vite-plus` from the root `package.json`, the `peerDependencyRules` allowance from `pnpm-workspace.yaml` and its row from 0010. Vite, Vitest, `@vitest/coverage-v8`, Oxlint, `oxlint-tsgolint`, Oxfmt and tsdown stay as direct exact pins, bumped like any other dependency. The gate is `pnpm run check`, as it already was.

## Consequences

- vite-plus and its closure leave the lockfile, along with the optional Vitest peers (browser mode, UI) it alone resolved; `strictPeerDependencies` holds with no exceptions.
- Nothing keeps the VoidZero tools on one set of versions any more. A bump of one (Vitest and `@vitest/coverage-v8` in particular) must check the others' peer ranges, which `strictPeerDependencies` enforces at install.
- 0001's monorepo, pnpm workspace and supply-chain parts stand unchanged.
