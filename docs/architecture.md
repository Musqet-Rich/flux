# Flux V3: architecture

How the parts fit. The six documents in [`design/`](design/) say how each works and why; where this page and they differ, they win.

## Parts

| part                | runs                       | does                                                                                 |
| ------------------- | -------------------------- | ------------------------------------------------------------------------------------ |
| `apps/fluxd`        | on each box, Node          | runs the agents, writes this box's log, keeps copies of the others'                  |
| `apps/relay`        | on a server, Node and Hono | passes sealed frames between apps and boxes, serves the app                          |
| `apps/app`          | in a browser, React        | shows and steers every session through any one box that is awake                     |
| `packages/protocol` | inside all three           | the message definitions: types, guards, framing, encryption. No runtime dependencies |

Boxes reach each other directly when they can and through the relay when they cannot. The app always goes through the relay.

## Trust

- **A full box is trusted with everything.** Its agents run code, and it can command every other box.
- **A paired app** may do anything its operator can. It is paired once and can be removed.
- **The relay is not trusted.** It cannot read or forge a message. It sees timing, sizes and which room a connection joins.

## Beside V2

V2 and V3 run on one machine and share nothing. These are V3's defaults. fluxd refuses V2's data folder and the relay refuses V2's port:

|                                                  | V3         | set with                  | V2        |
| ------------------------------------------------ | ---------- | ------------------------- | --------- |
| data folder                                      | `~/.fluxd` | `FLUXD_DATA`              | `~/.flux` |
| relay port                                       | 8797       | `FLUX3_RELAY_PORT`        | 8787      |
| fluxd port, for direct connections between boxes | 8798       | not built yet             | none      |
| app dev server                                   | 5183       | `apps/app/vite.config.ts` | 5173      |

The relay listens on 127.0.0.1 only; a reverse proxy in front of it terminates TLS.

## The app's connection

`apps/app/src/connection/` has two layers (document 2, section 2.3):

- **`seam.ts`** is all the app knows of how it reaches a box: open (with the boxes to avoid), send a frame, a frame arrived, closed, and one member action. It also says who is in the network. Below it is the real way or `packages/pretend-fluxd`.
- **`connection.ts`** is above it and the same for both: questions with a time limit, changed values, commands that are sent until there is a result, the list of sessions, and a session followed live with its queue, without gaps or doubles. What changes is a `Watched`: `now` and `watch`, as React's `useSyncExternalStore` takes them.

`packages/pretend-fluxd` (ADR 0067) is a small fluxd in memory with invented boxes and sessions. It is never in a release.

## The app's screens

`apps/app/src/` beside `connection/`:

- **`list/`** and **`page/`** are plain TypeScript: where a session stands in the inbox (4-session-life, 2.3), the groups and teams, the words on a row, the address, the clock of the box. They hold what outlives a screen, as a `Watched`.
- **`hooks/useWatched.ts`** is the only way a component listens to a `Watched`.
- **`ui/`** has the components. They show what they are given. Each session of the list is in an `ItemGuard`, so a fault in one leaves the rest.
- **`styles/theme.css`** has every colour. Nothing is written into the page itself, as the relay's Content-Security-Policy lets only our own files run.

`choose-seam.ts` picks the way to a box when the app is built. `e2e/app-build.test.ts` searches the build of a release for the pretend fluxd and fails if any of it is there.

## What exists today

`packages/protocol` has every message definition of 3.0, one reader per message, from untrusted text to a typed value or a named refusal:

- the frozen shapes (document 2, section 2.1): `relay-message`, `guest-frame`, `handshake-hello`, `pairing-link`, `door-message`, `member-record`, `entry`, `features`, `carry-over`;
- the entries: `entry-kinds` with the bodies, `settings`, `stamps` for order and for which version is in force;
- the traffic: `channel-message` with `frame`, then `requests`, `topics` and `commands`.

An entry that a box does not understand is kept as its text and passed on. The store is not there yet.

Its folder `src/secure/` holds everything that uses a key, on WebCrypto alone, so one code runs in Node and in the browser: the keys and ids of members, a host's proof to the relay, the handshake, the sealed channel, and the digits and proof of pairing. The exact bytes are written down beside the code there and held by `src/golden/`.

fluxd itself prints its data folder and exits.

The app shows the session list and the title of the session that is open. It runs on the pretend fluxd with `pnpm --filter @flux/app run dev`, or built with `--mode demo`, which goes to `dist-demo/` and never where a release is packed from. A release has no way to a box yet, so it shows one line.

In fluxd, `src/agent/agent.ts` is all the rest of fluxd may know of an agent: start, messages with ids, stop, questions, usage, events. Nothing in it names one. `scripted-agent.ts` is an agent that follows a script, for the tests of everything above it.

`src/agent/claude/` is the only place that knows Claude Code. It runs the person's own installed `claude` and exchanges JSON lines with it. `start-claude.ts` is the one way to start it, always with the sign-in, server address and proxy that were agreed to held against a repo's settings. What it relies on that Anthropic does not document is in `undocumented.ts`. `claude-history.ts` reads which messages it has read, and keeps its histories from being cleaned up. `find-sign-ins.ts` lists all that would change who pays or where messages go; whatever is held back unasked is in that list. What Claude is started with can hold a proxy's password, so it goes through `starting/` in the data folder, open to the user only and emptied at fluxd's start. `test/contract/sign-in-names.ts` compares the names Flux knows with those in the installed program.
