// The Flux manual (ADR 0063 § 10): one Markdown text for agents and people alike, rewritten for
// v2.0.0. It is BUNDLED INTO THE BINARY: docs/ does not ship, and a release cannot add a file
// (docs/releases.md § Adding a bundle file). The daemon writes it to `<data dir>/manual.md` at each
// start (manual-file.ts), which every session's role card names (chain-floor/role-card.ts), and
// `flux help [term]` looks it up by section (manual-sections.ts, help-lookup.ts). Keep it answer-shaped: one `##`
// section per topic. A removed tool is named only under "Changes in 2.0" (manual.test.ts).

export interface ManualSection {
  title: string;
  // Extra terms that should match this section but do not appear in its title, for the lookup
  // scorer (help-lookup.ts). Case does not matter.
  keywords?: string[];
  body: string;
}

export const manual = `# The Flux manual

This manual ships with the Flux daemon and serves agents and people alike. Each session's prompt
carries a short role card; this file has the detail behind it.

## Overview

Flux gives a coding agent its own computer (the "box") and lets the operator steer and review it
from a phone or laptop. Three parts talk to each other: the daemon runs on the box beside the
agents, a relay on a server forwards traffic and serves the web app, and the PWA is the remote.
The operator pairs a device once, then creates sessions, each an agent working in its own git
worktree, and watches the chat, answers questions, reviews diffs and pull requests from the app.
The box is fully trusted and runs agents with permissions bypassed; the relay only sees encrypted
frames, never code or keys.

## Roles

Sessions form a tree with fixed tiers by depth, enforced by the daemon. The role follows the
depth, so nothing is opened with a role argument.

- **Director**: depth 0, one per box, opened by the operator. It opens Leads only, at most 8 live
  at once.
- **Lead**: depth 1, under the Director. It opens Builders only, at most 8 live at once, and runs
  on Claude Code.
- **Builder**: depth 2, under a Lead. It opens nothing.
- **Top-level session**: any session with no live parent (the Director, a session the operator
  opened outside the tree, or one whose parent is archived). The operator manages it directly.
- **Plain manager**: a session started from an Agent with \`manager\` set, outside the tiers. It
  has the four manager tools, opens plain sessions only (never a manager), and is top-level unless
  it has a live parent.

A managed session is one with a parent. Archived sessions do not count against a cap. Opening
needs no approval from the operator; the app shows an info card for each open.

## Agent tools

| Tool | Who | Purpose |
| --- | --- | --- |
| \`flux_report(kind, status, needs, next?)\` | managed sessions | The one upward call, at every turn end. |
| \`flux_choices(options)\` | top-level sessions, optional | Quick-reply buttons for the question in the reply. |
| \`flux_push(text)\` | top-level sessions, optional | Rings the operator's phone. Emergencies only. |
| \`flux_pr(pr)\` | every session | Read a PR's cached state and subscribe to it. |
| \`flux_open(repo, branch, harness, …)\` | managers (Director, Lead, plain manager) | Open a session one tier below, or a plain one. |
| \`flux_send(to, text, fresh?)\` | managers | Order one session, a list, or \`children\`. |
| \`flux_read(target?, full?)\` | managers | Read the sessions under you. |
| \`flux_update(target, title?, archive?)\` | managers | Rename or archive a session directly under you. |

A Builder has \`flux_report\` and \`flux_pr\`. A Lead adds the four manager tools. The Director has
\`flux_choices\`, \`flux_push\`, \`flux_pr\` and the four manager tools. A top-level session that opens
nothing has \`flux_pr\`, \`flux_choices\` and \`flux_push\`. The tools stay available whatever an
Agent's tool policy says.

## Reporting

A managed session ends every turn with one \`flux_report\`, replies to the operator included. On
Claude Code the Stop hook blocks a turn that has not reported, once per turn.

- \`kind\`: \`progress\` (still working), \`done\` (the task is finished), \`blocked\` (cannot go on),
  \`question\` (needs an answer).
- \`needs\`: \`none\`, \`manager\` (the manager must act) or \`operator\` (the operator must decide; the
  manager carries it up).
- \`status\`: what was done or found, in a sentence or two. \`next\` is optional.

The report shows as a card in the app. Text meant for a person goes in the reply or the report,
never only in a tool argument.

## Wakes

A session never waits. It ends its turn, and the daemon wakes it: on a report from below, a PR
change, a send, or after compaction.

- A report wakes the manager if and only if its kind is \`done\`, \`blocked\` or \`question\`, or its
  needs is not \`none\`. Nothing in the status or next text is read for this.
- Plain \`progress\` with needs \`none\` goes to the digest. It rides along with the next wake, or
  wakes the manager once the oldest such entry is 60 minutes old.
- A managed turn that ends with no report (a crash, or a harness with no Stop hook) wakes the
  manager once. So do a crash and a restart.
- Wakes gather for 5 seconds and are at least 2 minutes apart; anything else pending rides along
  with the next one.
- Only the Director and Leads are woken by reports. A plain manager is not woken by its sessions:
  they are top-level, have no \`flux_report\`, and answer in their replies. It checks on them itself
  when it next has a turn, such as when the operator writes to it: \`flux_read\` with no target
  lists each one's state, and with a target gives its digest, ending with its newest reply.

A wake arrives as a message from the daemon, not the operator. It starts
\`[flux wake] <n> entries; context <k> tokens\`, then one line per entry,
\`[flux] <entry id> <session> "<title>" <kind>: <text>\`, with the turn's final reply indented under
it. Delivery can repeat: record the entry ids acted on and skip any already seen. Once a wake is
acted on, end the turn.

## Talking to the operator

A top-level session's reply is its message and its status, on every turn, whether or not the
operator is watching. No tool call is needed to end a turn.

- **Questions.** For a material decision (design choices, destructive actions, ambiguous
  requirements) do not guess: ask in the reply with the problem, a recommendation and the
  options, then end the turn. The operator answers in the chat. A managed session raises the same
  in its reply and reports kind \`question\`.
- **Quick replies.** \`flux_choices\` adds 1 to a few short buttons for the question in this reply.
  The free-text box stays open beside them, and they go when the operator answers.
- **Pushes.** \`flux_push\` rings the phone. Use it only when the operator is needed now. At most one
  rings per 5 minutes, and quiet hours hold it until they end. Put the detail in the reply too.

Only top-level sessions reach the operator. A Builder's or Lead's need, crash or untaken wake goes
to its manager. The daemon pages the operator itself when a top-level session is down, crashed,
tripped a breaker, has not taken a wake for 30 minutes (time in a turn of its own does not count),
or has been in one turn for 2 hours with a wake waiting.

## Sending orders

\`flux_send(to, text, fresh?)\` is the one order a manager gives: a Director or Lead only to
sessions under it, a plain manager to the sessions it opened. A send is refused with
\`operator_active\` while the operator holds the target.

- \`to\` is one session id, a list of ids (at most 20; duplicates and your own id are dropped), or
  \`"children"\`: every unarchived session under you.
- One target gets the text as written. With several, each copy is labelled
  \`Broadcast from <sender> to N sessions: act on it, do not relay it.\` One refused target does not
  stop the others.
- **Do not relay a broadcast.** A Lead that receives a labelled broadcast acts on it itself and
  does not pass it on to its Builders. To give Builders an order, write a new one for them.
- \`/clear\` alone clears the target's context. \`/compact\`, with an optional focus, compacts it once
  it is idle. A slash command is never labelled.
- A message to a session whose context is large may be held while it saves its notes and
  compacts; it is delivered after, and the result says so.

Answer a session's question with \`flux_send\`.

## Reusing a Builder

A Lead reuses an idle Builder for the next piece of work and opens a new one only to run work in
parallel. A reused Builder keeps its worktree, so there is no fresh checkout per task.

- **Plain send.** The Builder keeps its context. A send to a Builder whose agent has exited
  resumes it with that context. A send to an archived Builder of yours, whoever archived it, unarchives and resumes it; it
  counts against your cap of 8 again, and at the cap it is refused. A plain send is never refused
  for unfinished work.
- **Fresh send.** \`fresh: true\` runs the daemon's own clear first: a new context in the same
  session and worktree, the same on every harness. Never type the agent's own \`/clear\` instead.
  A fresh send is refused, clearing nothing, while the Builder is mid-turn, while its worktree has
  uncommitted changes, or while a PR it published is still open; the error names the cause. When
  only PRs stand in the way they are read from GitHub first; if it cannot be reached the send is
  refused, saying so. A PR it only read with \`flux_pr\` does not count. A fresh send to an
  archived Builder runs the same checks, then unarchives and clears it. A fresh send or \`/clear\` is also refused while the
  Builder is compacting with a message from the operator held: only the operator can drop it.
- \`fresh\` with \`/compact\` is refused: it would compact nothing, so send one or the other.
- A plain \`/clear\` or \`/compact\` to an archived Builder is refused: send it a message to revive it,
  or send with \`fresh\`.

## Reading the tree

\`flux_read\` is read-only.

- No target: your children, one line each (id, state, harness, branch, title, context size,
  account use), then each one's last report in full and any question it is waiting on. Read this
  first; read a target only when the report is not enough.
- A target: its digest, opening with what it is doing now (its state, the message its turn is on,
  anything held or queued), its context, its last 40 events in short, then its newest reply.
- \`full: true\`: the logged reports, replies and state changes themselves, payloads in full, the
  newest 50, of the target or of every session under you.

## Opening and archiving

- \`flux_open(repo, branch, harness)\` opens a new session one tier below (a plain manager's is a
  plain session), on its own worktree.
  \`repo\` may be a repository name the box knows. Optional: a saved agent (it never sets the tier),
  a model, an effort, a base branch and a title. With no base, a new branch starts from
  \`origin/<branch>\` when origin has it, else from the remote's default branch.
- \`flux_update(target, title?, archive?)\` renames a session directly under you (for a plain manager,
  one it opened that sits under no one), archives it, or both.
  Archiving never deletes the branch or history, and is reversible. Archiving a session whose PRs
  are all merged, with nothing uncommitted or unpushed, also removes its worktree, gitignored files
  (build output, a local \`.env\`) with it; reviving it re-creates the worktree from its branch. Archiving is refused while the operator holds that session or it holds an operator message not yet given to it.
- Archiving or deleting a session stops every process its agent started, backgrounded jobs such
  as a dev server included (SIGTERM, then SIGKILL). An interrupt, a clear or a restart stops none.
- Close finished work: each manager has room for 8 live sessions under it. Deleting a session is
  the operator's alone.

## Pull requests and CI

The box asks GitHub about every watched pull request once a minute, in one query for all
sessions. \`flux_pr(pr)\` reads the cached state (open, merged or closed, the head, every check, the
reviews, mergeability and labels) and costs no API calls; never poll \`gh\` instead.

- A PR a session opens is subscribed once Flux sees it published. Reading any PR with \`flux_pr\`
  subscribes the session to it too.
- A subscribed session is woken, with a message starting \`PR owner/name#123 changed:\`, on a
  review, the checks on its head finishing, a merge conflict, a merge or a close. A new push alone
  does not wake it.
- A PR only read stays subscribed until a day after it was last read, at most 20 per session. One
  the session opened stays until it merges or closes.
- Waiting on CI, a review or a merge: report \`progress\` with needs \`none\` (status: waiting on PR
  #n) and end the turn. The change wakes you.

## Compaction

Flux compacts a session's context itself; no agent tool does. Once a Claude session's context
passes 150k tokens (the default) the running turn is told it will be compacted at the end of this
turn: save your notes to \`.flux/state.md\` and finish. At the turn end the report is logged first,
then the daemon compacts, then it starts a turn saying "compacted; resume from \`.flux/state.md\`".
That turn reports and routes like any other.

A turn that keeps going after the warning gets 5 more tool calls. Then, and at once past 200k,
every tool except \`flux_report\` and the notes file's read and write is refused with "compaction
due", so the turn ends. Messages sent meanwhile wait and go after, in order. The operator can also
send \`/compact\`, with an optional focus. The status bar shows context use, amber past 70% and red
past 90%.

A Director or Lead on Claude gets neither the warning nor the guard. Once one of its turns ends past
100k tokens the daemon compacts it before its next message, with no notes turn; the next trigger is
50k above the size it compacted to. Keep your notes file current as you go, since it is all you
resume from.

## Shared files

The box has one shared folder. It defaults to \`~/.flux/files\`; the box has a setting for it, but
the app has no field for it yet. An agent hands the operator a deliverable (a report, an export,
an image) by writing it there. The app's Shared tab lists the newest files first with the session
that wrote each; Markdown renders on click and other types download. A shared-folder path in a
reply or report shows as a link. The box serves only what is inside the folder, read-only. Do not
copy every file you touch.

## Messages from local scripts

A script on the box can message a session with \`flux send <session> <text>\`, or with the text on
stdin. Only the daemon's own user can use it. The agent sees the message fenced and labelled as
data from a local script, with no authority. Its turn reports up the tree like a manager's
message. Up to 16,000 characters; a blank message or an archived session is refused. With
\`--wait\` it blocks until the session is done, prints its last reply, and exits 0 when it
finished, 2 when it asks a question or reports blocked, and 1 otherwise (ended, archived, timed
out, an error, or the message dropped or never taken). \`--timeout <minutes>\` (default 10, at most
60) and \`--json\` go before the session. \`flux sessions\` lists session ids (\`--all\` adds archived
ones).

## Pairing a device

Run \`flux pair\` on the box (or start \`flux daemon\` at a terminal): it prints a QR code and a
one-time URL. In the app, tap Pair and scan the QR or paste the link. The window is open for 10
minutes; run \`flux pair\` again if it lapses. Any number of devices can pair, and each is trusted
until revoked, from another device in Settings or with \`flux devices rm <id>\` on the box. One
device can be paired with several daemons and has one open at a time: Settings › This device ›
Pair another daemon, or the daemon picker in the header. Unpair this device forgets the open
daemon on this device; getting back needs a fresh \`flux pair\`.

## Sessions

A session is one agent process working in one git worktree, with its own chat and timeline.
Create one from the New screen: a repository, a branch and a harness, optionally an Agent. Clear
context, or \`/clear\` typed in the composer, starts a fresh agent in the same worktree. Archive
hides a session and can remove its worktree (refused, naming what it would lose, unless you
discard); Reopen brings it back while the worktree exists. Delete removes it permanently, and only
the operator can. Model & effort in the session menu sets either for this session and restarts
the agent with the conversation resumed. Rename sets the tab's title. On a keyboard, Ctrl+Alt+←
and → (⌃⌥ on a Mac) move between tabs, and Ctrl+Alt+M (⌃⌥M) focuses the message box; Settings ›
This device offers other chords, or Off.

## Harnesses

A harness is the runtime that hosts the model: Claude Code (\`claude\`), Pi (\`pi\`) or opencode
(\`opencode\`). The box must have the binary on its PATH, or the session is refused with
\`agent_unavailable\`. A Lead must run on Claude Code, for its Stop hook. The report gate and the
compaction guard are Claude Code hooks; on pi and opencode a missing report is caught after the
turn instead.

## Agents

An Agent is a saved preset picked at session create: harness, model, effort, role and tools. The
role is extra prompt text appended after Flux's own, so it can steer the agent but never cut the
operator's channel. Tools has four modes: \`all\`, \`allow\` (only the listed tools), \`deny\`
(everything but the listed tools) and \`none\` (no built-in tools). The Flux tools stay available in
every mode. The manual is a file, so an Agent without a read tool (\`none\`, or \`allow\` without
\`Read\`) cannot open it. Unset fields fall back to the box default. A saved agent never sets a
session's tier.

## Skills

Skills are reusable instructions stored on the box, shared by every session. Add, edit or delete
them in Settings. In the composer, typing \`/name\` lists matching skills; picking one inserts it.

## Settings

Settings holds paired devices (with Revoke), this device's own choices and the daemons it is
paired with, and the box's runtime settings: the repositories directory, the default harness, and
which events send a push. The shared folder is a runtime setting too, but has no field here yet.
Runtime settings apply at once and override the box's startup environment. Environment-only values
(relay URL, data directory) show read-only. Saved Agents and Skills, and the agent's own global
config, are edited there too.

## Updating

Flux ships as one versioned build for all three parts. Settings shows the box and app versions,
and offers Update daemon when the box is behind a published release. The box fetches the release
and checks its signature and per-file hashes against built-in keys before installing. \`flux update
--check\` checks a release without applying it. Busy sessions are warned first and waited for, at
most 10 minutes; Update now goes ahead at once. The daemon then restarts into the new version
under its supervisor (\`flux service install\`), and each session it stopped is told what was
stopped and what is new. \`flux help what's new\` lists recent changes.

## Troubleshooting

- "no running daemon" from \`flux pair\` or \`flux devices\`: start \`flux daemon\` or its service.
- A disconnected banner: the box or relay is offline; the app reconnects and re-syncs by itself.
- Pairing fails: the 10-minute window may have lapsed; run \`flux pair\` again.
- "Box is on protocol N; update it": the box is older than the app; update the daemon.
- \`agent_unavailable\`: the harness binary is not on the box's PATH.
- A device was revoked: pair it again.

## Changes in 2.0

Flux 2.0 replaced the agent tools with the eight above. Each removed tool's replacement:

- \`flux_notify\` and \`flux_ask\`: a managed session calls \`flux_report\`; a top-level session asks in
  its reply, with \`flux_choices\` for buttons and \`flux_push\` to ring the phone.
- \`flux_session_answer\`: answer with \`flux_send\`.
- \`flux_pr_status\`, and blocking or background \`flux_pr_wait\`: \`flux_pr\`, whose subscription wakes
  the session.
- \`flux_session_wait\`: end the turn; a report from below wakes a Director or Lead. A plain manager
  is not woken, and reads its sessions' replies with \`flux_read\` instead.
- \`flux_compact\`: the daemon compacts at a turn end.
- \`flux_file_send\`: write the file into the shared folder.
- \`flux_help\`: this manual, named in every role card.
- \`flux_sessions_list\`, \`flux_session_read\` and \`flux_events_read\`: \`flux_read\`.
- \`flux_session_open\`: \`flux_open\`.
- \`flux_session_send\` and \`flux_session_broadcast\`: \`flux_send\`.
- \`flux_session_close\` and \`flux_session_rename\`: \`flux_update\`.
- The \`report: each\` and \`batch\` options are gone: the typed wake rule decides.
- The roles field marshal, general and captain are now Director, Lead and Builder.
`;
