# Flux V3: engineering rules

Tools enforce these where they can (§ What the tooling enforces). The rest is followed exactly and checked in review. Changing a rule means changing this file in the same PR.

## Layout

```
apps/fluxd/         Node. Runs on each box.
apps/relay/         Node and Hono. Passes sealed frames, serves the app.
apps/app/           React and Vite. The app in the browser.
packages/protocol/  Message definitions, guards, framing, encryption. No runtime dependencies.
packages/pretend-fluxd/  A pretend fluxd inside the page. Development and tests only (ADR 0067).
e2e/                Tests of the built parts together. Not a package, imports none.
scripts/            What a person types: `start.ts` for a trial and `fluxd.ts` for a command to it, `adr-next.sh` for a new ADR. `typecheck.ts` is what `pnpm run typecheck` runs. `build-release.ts` and what the builds of the apps share. `release/` drafts a release for the workflow, and has the command by which the operator signs it.
docs/               This file, architecture.md, guide.md for who uses Flux, try-it.md for a trial from the source, releasing.md, relay-image.md, beside-v2.md, design/ (the six design documents), adr/.
```

What two apps share lives in `packages/protocol` or does not exist; `packages/pretend-fluxd` is for tests and development only. There is no `utils` package. A helper that is not protocol is copied; a third copy is the time for a new package and an ADR.

## Toolchain

| concern  | tool                                                                                                                                                                                    |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| packages | pnpm 11 workspaces. Nothing younger than a day is installed, and no dependency's install script runs unless allow-listed in `pnpm-workspace.yaml`                                       |
| gate     | `pnpm run check`: format, lint, ADR numbers, retired terms, types, tests with coverage. The pre-commit hook and CI run exactly this                                                     |
| bundling | Vite for the app; tsdown for fluxd and relay, one ESM file each with all packages bundled in, so that each needs nothing but Node                                                       |
| tests    | Vitest; `node:test` for `e2e/`                                                                                                                                                          |
| lint     | Oxlint with type-aware rules, `.oxlintrc.json`                                                                                                                                          |
| format   | Oxfmt, single quotes, Markdown too                                                                                                                                                      |
| types    | TypeScript 7.1.2, `tsc --noEmit` per package                                                                                                                                            |
| Node     | 24.11 or later (ADR 0035), pinned in `.node-version`. CI also runs on Node 26, for information. Sources run without a build, by type stripping. Not Node 25: tsdown does not support it |
| hooks    | shell scripts in `.githooks`, set up by `pnpm install`                                                                                                                                  |

## TypeScript

`tsconfig.base.json` is extended by each package. Not negotiable:

```json
{
  "strict": true,
  "noUncheckedIndexedAccess": true,
  "exactOptionalPropertyTypes": true,
  "noImplicitOverride": true,
  "noFallthroughCasesInSwitch": true,
  "noPropertyAccessFromIndexSignature": true,
  "verbatimModuleSyntax": true,
  "isolatedModules": true,
  "module": "ESNext",
  "moduleResolution": "bundler",
  "target": "ES2024",
  "erasableSyntaxOnly": true
}
```

`packages/protocol` adds `isolatedDeclarations`, `declaration` and `rootDir: "src"`.

- No `any`. `unknown` at boundaries, narrowed by a type guard.
- No `as` casts except `as const` and in tests. No `!`.
- No enums, namespaces, parameter properties or decorators.
- `import type` for types. Relative imports carry their extension.
- Exported functions state their return type.
- `interface` for object shapes, `type` for unions. Discriminated unions over class hierarchies.
- Throw `Error` subclasses defined in the package, never a plain `Error`, a string or an object.

## Code style

- Files are `kebab-case.ts`, with one primary export named after the file. Types beside it are free.
- Functions over classes. A class is for something with a real life of its own, such as a connection.
- Arrow functions everywhere. A generator or a real `this` is the exception, with a comment why.
- No default exports except in tool config files. ES modules only.
- A new file is at most 300 lines, any file at most 500.
- Comments say why, never what. No commented-out code. No note of something left to do: that is an issue.
- Built-ins are imported with the `node:` prefix. Prefer what the platform has: `fetch`, `WebSocket`, WebCrypto, `node:sqlite`, `structuredClone`, `AbortController`.

### React

- Function components, `PascalCase.tsx`, one exported per file. Small parts that only it uses may stand beside it. A class only for what React gives to no function: the error boundary (`ItemGuard`), and what must be read just before the page changes (`RowFocus`, `FocusKeeper`).
- Hooks are `src/hooks/useThing.ts`, one per file.
- No state library or router without an ADR.
- Logic lives in plain TypeScript that a test can call without a page. A component shows what it is given.
- Colours come from CSS custom properties, but for shadows, what dims the page, the code to scan and what a command says in colours of its own.
- An icon-only button has an `aria-label`. `ui/Tip.tsx` shows it with the mouse and the keyboard, so it needs no `title`.
- An icon is one file of `@phosphor-icons/core`, named in `ui/drawings.ts` by what it means (ADR 0072). Never the package's index, and not its React package: the lint and the build refuse both.
- Oxlint's React and accessibility rules are on.

## Testing

- A test is `thing.test.ts` next to `thing.ts`, or `.test.tsx`. One about several modules together has a name of its own that says what it is about.
- `packages/protocol` has a test file for every module and 100% coverage, branches included. With `noUncheckedIndexedAccess`, `data[i] ?? 0` is a branch no test can reach, so the gate refuses it: use `DataView`, `charAt` or a loop with checked bounds.
- Test the ways it fails too. A bug fix comes with a test that fails without it.
- fluxd and relay: unit tests for logic, and tests that run the real thing in-process, with real SQLite in a temp folder and a real WebSocket on a free port. Never mock our own modules; replace only the agent process.
- Agents are tested against captured output under `test/fixtures/`. It is captured again when an agent changes, never edited by hand. The repository is public, so capturing includes removing names, addresses, paths and credentials.
- What `packages/protocol` has frozen is held by golden files, `src/golden/*.json`: a message and how it reads. They are written by hand from the design, so the rule on captured output does not apply to them. An example may be added, also an invented future one. One that is there never changes.
- An app test that needs a document (clicks, focus, an error inside React), as most do, starts with `// @vitest-environment happy-dom`. One that only looks at what is drawn uses `react-dom/server`.
- No sleeps: await the thing. No snapshots. No `.only`, `.skip` or `.todo`.
- fluxd waits for the drive at each commit (1-log, 3.1) and after files such as its key, and has no way to turn that off. Its tests do without, in their own process (`apps/fluxd/test/set-up.ts`), as a drive that stands still for seconds would hold up every one of them. A commit is still one. A test file about a crash, a kill, a restart, a full disk, damage, repair or what is flushed writes as fluxd does: its first line is `// @full-writes`, and a slip in that stops the file. A restart in good order, with nothing lost or cut off, does not need it. If in doubt, it has that line. A program that a test starts always does.
- Tests use a temp folder and a free port, never a real data folder, login or running Flux.
- A test never reaches the real launchd but in the macOS job of CI: launchd has one fluxd for each user, whatever home folder a test gives it, and keeps it after the test. So each fluxd and each installer that a test makes or starts has a stand-in for `launchctl` that refuses (`apps/fluxd/test/no-launchctl.ts`). Make or start one only with the helpers that see to it. In `e2e/`, where the programs are as they are built, whatever asks for a service calls `thrownAwayMac()` first.
- Nor does a test reach the real systemd but in the Linux job of CI, `service-linux`, for the same reason. The same helpers see to it that no fluxd of a test finds systemd, also on a computer that has it. Unit tests give `test/stand-in-systemd.ts`, and in `e2e/` whatever asks for a service on Linux calls `thrownAwayLinux()` first.
- No test removes anything outside the system's temp folder. `fluxd remove` deletes, so each fluxd that a test makes or starts has a check at the start of the functions that look at a home or data folder for that, delete there, end its service or change what git keeps of a worktree. It throws if the path is anywhere else, wherever links lead (`apps/fluxd/test/only-temp.ts`). Vitest has it only if it is started in the folder of the repo, so no test of this begins without it. Whoever adds such a function adds it there.
- `pnpm run typecheck` runs tsc for every package, the tooling and the app's tests against the relay, three at a time.
- `pnpm run typecheck:quick` is for use while you work: lint and the types of the whole repository in a few seconds. Oxlint checks the types with a TypeScript 7 of its own, not the one of the full check, so the two may differ now and then. tsc has the last word, and the hook and CI run only that.
- `pnpm run test:related` is for use while you work. It runs the tests that import a file changed since the merge base with `origin/v3`, committed or not. It follows imports only, so it is blind to a file that a test reads at run time (a captured output, a document), to a program that a test starts, and to `e2e/`. After such a change, name the test file: `pnpm exec vitest run <file>`. A change to the protocol reaches most tests. It never replaces the full check, which the hook and CI run.
- `pnpm run e2e` builds everything, starts the built relay and fluxd, by themselves and by `pnpm start`, starts the files of both alone in an empty folder, and searches the built app for the pretend fluxd. It also tries what the test with V2 stands on (`beside-guards.test.ts`, `beside-loading.test.ts`, `beside-waits.test.ts`, `beside-faults.test.ts`, `beside-at-rest.test.ts`). It needs an installed Chrome.
- `pnpm run e2e:image` builds everything, makes the relay's image, runs it with the limits it is meant for, and has the comparison of a release read it. It needs Docker and Docker's own registry, keeps nothing and pushes nothing. CI runs it in the job `e2e`.
- `pnpm run e2e:path` builds everything and goes the whole path: the installed Chrome with the built app, the built relay and fluxd, and a scripted agent that is the first `claude` on fluxd's PATH. Behind it are stand-ins that only refuse. It needs Google Chrome. Nothing that is started reaches anything outside the machine, but `beside-v2.test.ts` first loads V2 from GitHub, by fixed hashes and without a sign-in, and fails if it cannot. That one runs V2 and V3 side by side ([beside-v2.md](beside-v2.md)). `whole-path.test.ts` goes from the pairing to the removal of the browser. Each `journey-*.test.ts` begins with a browser that is let in and goes through a day's work, on a wide screen or on that of a phone with touch. They run side by side, each with a relay, a fluxd, a Chrome and a made-up home of its own. That of `journey-update-warning.test.ts` is bundled without `launchctl`, as it is updated: a stand-in starts it again in place of launchd. Each wait is for something the page or fluxd shows. With `FLUX_PICTURES=<folder>` the journeys of a team save a picture of each screen that they look over. fluxd reads the managed settings of Claude Code on the machine, if its organisation has put any there, and then the path may stop at who pays.
- `pnpm run e2e:service` tries the service and an installation by `install.sh` with the real launchd, which has one for the user and not one for each test, also with V2's service beside it, and the part of the rehearsal that needs launchd. It refuses to run on anything but a macOS runner of GitHub. Every other test gives a stand-in for `launchctl`.
- `pnpm run e2e:service-linux` tries the service and an installation by `install.sh` with the real systemd. It refuses to run on anything but a Linux runner of GitHub.
- `pnpm run rehearse` plays a release candidate made of the commit that is checked out: from the tag to the public page with a stand-in for GitHub and a key made for the run, and the update of the relay's image behind a proxy with HTTPS, with a browser and a fluxd connected, and what a person does with the first candidates on a computer that is a container: install, update, mend, go back, remove. It says how long each took. It needs Docker, Docker's own registry, Google Chrome, `openssl` and `jq`, and a clone with all of its history. It publishes nothing. It refuses to run with changes that are not committed, as some parts are built from the commit and some from the folder; `FLUX3_UNCOMMITTED=1` is for trying the rehearsal itself. `FLUX3_BESIDE=<milliseconds>` sets how long the old and the new relay stand side by side. The workflow `rehearsal` runs it when the branch `v3-rehearsal` is pushed.
- What a busy month costs is measured by hand, never in the suite: `COST="<days> <rounds a day> <tens of closed sessions> <quiet minutes>" pnpm exec vitest run --config apps/fluxd/test/cost/vitest.config.ts`. It has fluxd's own writers make the log of such a month in a temp folder, starts a fluxd with a stand-in for the agent on it, and says for how long fluxd was held up at a start, a message, an order and so on, and by which functions. `COST="30 45 200 2"` takes about a quarter of an hour, and only a machine that does nothing else gives numbers to compare.

## Dependencies

Every package is something to attack and to maintain. The default answer is no.

1. Look up the current version (`pnpm view <pkg> version`), its releases and open issues. Never from memory.
2. Add its row to the ledger, `docs/adr/0010-dependencies.md`: what it does, why neither the platform nor 50 lines of ours can, downloads, maintainer, licence, how many packages it brings.
3. Pin the exact version. No `^`, no `~`.
4. It runs no install script, unless allow-listed with a reason.

Development tools follow the same steps with a lower bar. A row in the ledger's "Removed in V3" part is history, not approval.

Rejected, so nobody proposes them again:

- `express`, `fastify`: Hono is smaller and standards-based.
- `zod`, `valibot`, `typebox`: hand-written guards (ADR 0009).
- `better-sqlite3`: `node:sqlite` is built in.
- `libsodium`, `tweetnacl`: WebCrypto and `node:crypto` have what we use. Never our own primitives.
- `monaco-editor`: too large, poor on touch.
- `dotenv`: `node --env-file`.
- `lodash`, `date-fns`, `uuid`: the platform has it.

`ws` is for the server side, and for fluxd's line to the relay: Node's own `WebSocket` shows no pings and cannot send one, so a relay that has gone would never be noticed, and it can neither stop reading nor cut a connection off. Every other client uses the native `WebSocket`.

## Git

- Branch from `v3`, one small pull request per slice into `v3`. Always green. `main` is V2 and gets fixes only (ADR 0065).
- Conventional Commits: `<type>(<scope>)?!?: <subject>`, at most 100 characters. Types: `feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `ci`, `build`. Scopes, optional: `fluxd`, `relay`, `app`, `protocol`, `docs`, `repo`.
- Pull requests are squash-merged, so the title follows the same rule. Fixing a title does not run CI again; push a commit after it.
- Every commit passes `pnpm run check`. Never `--no-verify`, never a force push to `v3` or `main`.
- A pull request says why, and links the ADR if a decision was made.
- The repository is public. No personal details, company, machine names, local paths or session text in code, commits, pull requests or documents. Say "the operator".

## Security

- No secret in the repository, a log or a message.
- Randomness comes from `crypto.getRandomValues`, `crypto.randomBytes` or, for an id, `crypto.randomUUID`.
- Nonces of sealed frames are counters, never random, never reused. Those of the handshake are random.
- The relay logs no room and no address.
- GitHub Actions are pinned to full commit SHAs.
- Updating a dependency is a reviewed diff.

## What the tooling enforces

- **`pnpm run check`**: format, lint, one number per ADR, no retired role names, types, tests, protocol coverage.
- **`.githooks/pre-commit`**: Node version, exact pins, ledger rows, secret shapes, the added-line rules (TODO without an issue, commented-out code, decorators, `function`, plain `Error`, timers in tests, tests that do not run, file size, one export named after the file, hook names, a test beside every protocol module), lockfile drift, then the check.
- **`.githooks/commit-msg`**: the commit format.
- **CI**, on every push and pull request: `check`, `audit`, `hooks` (the checks' own tests), `diff` (the pre-commit rules over the range), `e2e`, `whole-path`, `service` on macOS, `service-linux` with systemd, and `check` and `e2e` once more on Node 26. `commits` runs on pull requests only. For a branch of this repository most run once, on the push.

Deliberate exceptions carry `rules-allow` or `secrets-allow` on the line, which shows in review. `.github/rulesets/main.json` covers `main` only, so on `v3` whoever merges makes sure every job is green.

## Done means

1. The check passes here and in CI.
2. New and changed behaviour has tests.
3. `architecture.md` is updated for structure, an ADR for a decision, the ledger for a package. A design document that cannot work is a reason to stop and say so.
4. The commit message says why.
