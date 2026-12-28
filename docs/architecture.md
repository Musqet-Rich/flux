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
- **`connection.ts`** is above it and the same for both: questions with a time limit, changed values, commands that are sent until there is a result and listed until they are done or dismissed, the list of sessions, the values in force, which boxes are awake, and a session followed live with its queue, without gaps or doubles. What changes is a `Watched`: `now` and `watch`, as React's `useSyncExternalStore` takes them.

`packages/pretend-fluxd` (ADR 0067) is a small fluxd in memory with invented boxes and sessions, and lines that break, go silent or slow down on request. It is never in a release. Its `sharedChecks` say, frame by frame, what the design promises an app; they run against it now and against the real fluxd once there is one.

## What exists today

`packages/protocol` has every message definition of 3.0, one reader per message, from untrusted text to a typed value or a named refusal:

- the frozen shapes (document 2, section 2.1): `relay-message`, `guest-frame`, `handshake-hello`, `pairing-link`, `door-message`, `member-record`, `entry`, `features`, `carry-over`;
- the entries: `entry-kinds` with the bodies, `settings`, `stamps` for order and for which version is in force;
- the traffic: `channel-message` with `frame`, then `requests`, `topics` and `commands`;
- `rc-format`: the number both ends of a release candidate send, and refuse each other over if it differs (document 2, section 3.5).

An entry that a box does not understand is kept as its text and passed on. The store is not there yet.

Its folder `src/secure/` holds everything that uses a key, on WebCrypto alone, so one code runs in Node and in the browser: the keys and ids of members, a host's proof to the relay, the handshake, the sealed channel, and the digits and proof of pairing. The exact bytes are written down beside the code there and held by `src/golden/`.

The three apps have one small file each, with its test. The relay answers `/healthz`. fluxd prints its data folder and exits. The app is a page with one line on it.

In fluxd, `src/agent/agent.ts` is all the rest of fluxd may know of an agent: start, messages with ids, stop, questions, usage, events. Nothing in it names one. `scripted-agent.ts` is an agent that follows a script, for the tests of everything above it.

`src/agent/claude/` is the only place that knows Claude Code. It runs the person's own installed `claude` and exchanges JSON lines with it. `start-claude.ts` is the one way to start it, always with the sign-in, server address and proxy that were agreed to held against a repo's settings. What it relies on that Anthropic does not document is in `undocumented.ts`. `claude-history.ts` reads which messages it has read, and keeps its histories from being cleaned up. `find-sign-ins.ts` lists all that would change who pays or where messages go; whatever is held back unasked is in that list. What Claude is started with can hold a proxy's password, so it goes through `starting/` in the data folder, open to the user only and emptied at fluxd's start. `test/contract/sign-in-names.ts` compares the names Flux knows with those in the installed program.
