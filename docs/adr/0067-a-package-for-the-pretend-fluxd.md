# 0067: The pretend fluxd and the shared checks are a package of their own

Status: accepted, 2026-12-28.

## Context

The app is built and shown against a small pretend fluxd inside the page (2-messages-versions, 2.3). One list of checks, frames in and frames out, has to run against both the pretend and the real fluxd, so that the pretend one cannot drift into promising what the real one does not do.

Four places need this code: the app in development, the public demo, the tests of fluxd, and the tests of the whole path. `packages/protocol` is not the place: it ships inside every part, and it holds messages, not behaviour.

## Decision

1. **`packages/pretend-fluxd`** holds the pretend fluxd and the shared checks. It depends on `@flux/protocol` only, and runs in a page and under Node.
2. **It is a development dependency wherever it is used,** and in no release of fluxd, the relay or the app. The one thing built with it is the demo (3-security, 3.9).
3. **It does not import the app, nor the app's seam.** It states its own end of the line, and TypeScript holds the two together where the app's tests connect them.
4. **It offers nothing the frames do not have.** What it cannot do it refuses with the codes a real box uses.

## Consequences

1. A change to what a box does is made in the real one, the pretend one and the checks together.
2. The app's normal build must leave the package out. The slice that puts the app on screen chooses between the two ways when it builds, and checks this.
