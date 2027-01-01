# Architecture decision records

One file per decision. Numbered, never deleted. To change a decision, write a new ADR that supersedes the old one and mark the old one `Superseded by NNNN`.

ADRs 0001 to 0064 were written for V2. On this branch they are history: 0065 says which still hold, and the files and documents they name are on `main`.

Format: Context, Decision, Consequences. Keep each under a page.

## Numbers

Several lanes write ADRs at once, so take a number before writing one, not when it merges:

1. Run `sh scripts/adr-next.sh`. It prints the next free number: one past the highest on `origin/main` or `origin/v3` or claimed by an ADR file in any open PR, which it lists.
2. Claim it at once: push `NNNN-title.md` (a stub with the title is enough) with its row below, and open the PR, as a draft if the work is not ready.
3. If a merge still finds the number taken, renumber yours, its row and every reference to it.

`pnpm run check` fails when two files share a number, the table lists one twice, or a file has no row (`.github/scripts/check-adr-numbers.sh`). A gap is fine: a number given up is not reused.

| #    | title                                                                                              | status             |
| ---- | -------------------------------------------------------------------------------------------------- | ------------------ |
| 0001 | Monorepo with pnpm workspaces and Vite+                                                            | accepted           |
| 0002 | Node 24 as the only server runtime                                                                 | accepted           |
| 0003 | Dumb relay with end-to-end encryption, box as sole source of truth                                 | accepted           |
| 0004 | Vue 3 for the PWA                                                                                  | Superseded by 0065 |
| 0005 | CodeMirror 6, not Monaco                                                                           | accepted           |
| 0006 | Event log in node:sqlite, gapless per-session seq                                                  | accepted           |
| 0007 | Claude Code adapter: read from transcripts, write via swappable input                              | accepted           |
| 0008 | Flux-owned MCP tools for ask and notify                                                            | accepted           |
| 0009 | Hand-written type guards instead of a schema library                                               | accepted           |
| 0010 | Dependency ledger                                                                                  | living             |
| 0011 | Hono for the relay HTTP layer                                                                      | accepted           |
| 0012 | Pairing via QR in URL fragment, X25519 static keys, one-time secret                                | accepted           |
| 0013 | The daemon sends Web Push itself; the relay holds no subscriptions                                 | accepted           |
| 0014 | Git actions from the PWA spawn `git` and `gh`, emit no events                                      | accepted           |
| 0015 | Settings on the box, agent config as raw files, revocation as a notice                             | accepted           |
| 0016 | pi adapter: RPC mode, shared session id, Flux tools as a pi extension                              | accepted           |
| 0017 | Daemon lifecycle: bounded shutdown, one daemon per data dir, orphans                               | accepted           |
| 0018 | Session lifecycle: clear, archive with worktree removal, unarchive                                 | accepted           |
| 0019 | Handshake transcript bound into key derivation; TLS-only transport                                 | accepted           |
| 0020 | Attachments: chunked over the channel, stored outside the worktree                                 | accepted           |
| 0021 | Single-version releases; relay and PWA ship on tag, daemon self-updates                            | accepted           |
| 0022 | Daemon self-update: signed bundle, verify then re-exec, systemd/launchd                            | accepted           |
| 0023 | Harness vs Agent: harness is the runtime, Agent a preset compiled to flags                         | accepted           |
| 0024 | Boot-time SQLite migrations, versioned by user_version, forward-only                               | accepted           |
| 0025 | Manager agent: opt-in, audited fleet-control surface for agents                                    | accepted           |
| 0026 | Command runner: operator-only, ephemeral one-off command execution                                 | accepted           |
| 0027 | opencode as a third harness: an NDJSON, process-per-turn adapter                                   | accepted           |
| 0028 | Running model and effort as a logged `agent.spec`; Claude's effort read from its transcript        | accepted           |
| 0029 | Phosphor icons, one path string each, through an in-house `Icon` component                         | accepted           |
| 0030 | Theming: eleven tokens per scheme, light and dark, themes as JSON, self-hosted fonts               | accepted           |
| 0031 | An effort the operator sets in-band sticks: kept on the session, shown at once                     | accepted           |
| 0032 | Model and effort set from the phone: `sessions.restart` takes them, the agent respawns             | accepted           |
| 0033 | Split panes on a wide screen: the chat beside a pane of Changes and Files                          | accepted           |
| 0034 | A typed `/clear` is Flux's clear, and the timeline opens at the Context cleared marker             | accepted           |
| 0035 | Node 24 is the floor, not the only version: develop and commit on 24.11 or later                   | accepted           |
| 0036 | The agent offers files with `flux_file_send`: a copy, a `file.offered` event, a download card      | Superseded by 0063 |
| 0037 | Several daemons on one device: pairings by room id, one connection open, per-daemon cache and push | accepted           |
| 0038 | No localhost preview in Flux: the operator brings their own tunnel                                 | accepted           |
| 0039 | The delete refusal names the commits it would lose, on no remote and no kept branch                | accepted           |
| 0040 | The relay pings every socket and drops the ones that stop answering                                | accepted           |
| 0041 | The daemon gives up a relay whose pings stop                                                       | accepted           |
| 0042 | Manager hierarchy: a chain of command with event-driven upward routing                             | accepted in part   |
| 0043 | Remove Vite+; pnpm scripts call each tool directly                                                 | accepted           |
| 0044 | A Preview tab frames a URL the operator supplies                                                   | accepted           |
| 0045 | One PR poller in the daemon: a watch list, one GraphQL query a minute, `pr.changed` events         | accepted           |
| 0046 | Fleet triage: a session wait, each session's last report, the turn in flight, list filters         | accepted           |
| 0047 | Pure progress is digest from any turn                                                              | accepted           |
| 0048 | A self-update waits for busy sessions, warns them first, and tells them after                      | accepted           |
| 0049 | When the operator wrote, the reply is the status                                                   | accepted           |
| 0050 | An operator switch takes flux_ask away from new sessions                                           | Superseded by 0063 |
| 0051 | One what's-new source, bundled, read by help, the update message and the release notes             | accepted           |
| 0055 | Any notify passes the report gate, and so does a turn pausing to compact                           | Superseded by 0063 |
| 0056 | A manager's /compact to a busy session is queued, not refused                                      | Superseded by 0063 |
| 0057 | "Needs you" clears on an operator message mid-turn and on the field marshal's quiet info           | accepted           |
| 0058 | A background PR wait wakes the session itself, which waits on the PR meanwhile                     | Superseded by 0063 |
| 0059 | A local script sends a session a message, which the agent reads as data                            | accepted           |
| 0060 | Quiet pushes: progress stays in the feed, "needs you" waits while the operator is active           | accepted           |
| 0061 | The agent chooses when the phone rings; no presence gating                                         | accepted           |
| 0062 | An interrupt always stops the turn it was sent to                                                  | accepted           |
| 0063 | Agent tools for v2.0.0: Director, Lead, Builder, one report tool, daemon-owned waits               | accepted           |
| 0064 | The app holds a window of a session's log, not all of it                                           | accepted           |
| 0065 | V3 starts clean on its own branch                                                                  | accepted           |
| 0066 | fluxd runs the installed Claude Code, and the person's own sign-in decides who pays                | accepted           |
| 0067 | The pretend fluxd and the shared checks are a package of their own                                 | accepted           |
| 0068 | Reports that only inform start no turn, and each report is given once                              | accepted           |
| 0069 | Releases of V3: a signed manifest, checked before anything is used                                 | accepted           |
| 0072 | Phosphor icons in V3, one file each                                                                | accepted           |
| 0073 | Maths in messages: Temml for the tree, our own drawing, and one font                               | accepted           |
