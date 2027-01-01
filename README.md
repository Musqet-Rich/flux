# Flux V3

Run a team of coding agents on your own machines and steer them from your phone. Everything between your phone and your boxes is end-to-end encrypted; the relay in the middle passes bytes it cannot read.

**V3 has release candidates only.** [`docs/guide.md`](docs/guide.md) says how to install and use one, also beside V2. [`docs/try-it.md`](docs/try-it.md) is for a trial from the source. The released Flux is V2, on the [`main`](https://github.com/Musqet-Rich/flux/tree/main) branch.

## Working on it

Node 24.11 or later. Node 25 and later no longer bundle corepack: `npm install -g corepack`.

```sh
corepack pnpm install
corepack pnpm run check                    # format, lint, types, tests: the pre-commit gate
corepack pnpm run e2e                      # builds everything and starts the built relay and fluxd
corepack pnpm exec vitest run --project @flux/fluxd   # one package's tests
corepack pnpm --filter @flux/app dev       # the app on http://localhost:5183
node apps/relay/src/index.ts               # the relay, and the app if it is built, on http://127.0.0.1:8797
FLUXD_DATA=/tmp/fluxd-dev node apps/fluxd/src/index.ts
```

Read [`docs/engineering.md`](docs/engineering.md) before changing anything, then [`docs/architecture.md`](docs/architecture.md). Decisions are in [`docs/adr/`](docs/adr/). [`docs/releasing.md`](docs/releasing.md) is how a version goes out.

Licence: MIT or Apache-2.0, at your option. See `LICENSE-MIT` and `LICENSE-APACHE`.
