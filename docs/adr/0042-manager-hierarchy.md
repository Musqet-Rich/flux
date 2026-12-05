# 0042: Manager hierarchy: a chain of command with event-driven upward routing

Status: accepted in part. Build step 1 was accepted on 2026-11-30. Steps 2 and 3 were accepted on 2026-12-04, after step 1 had run in real use for about a week. The later steps (4) are still proposed. The specification is the design note, [docs/design/manager-hierarchy.md](../design/manager-hierarchy.md); "§ N" below means its section N.

## Context

ADR 0025 gave an operator-marked Agent five fleet verbs. The operator still juggles a tab per session, because every child's ask, idle and `done` goes to the phone. Three problems sharpened this:

- a worker ended its turn with questions in plain chat and sat idle for over 30 minutes on the critical path (step 2 fixes this);
- a session ran to 645k tokens of context for 3 days with no compaction, and nobody noticed (step 1 fixes this);
- a manager can't answer a child's ask: its send queues behind the ask until the 30-minute timeout (step 1 fixes this).

The goal is one chat with a top manager that runs the fleet, under three constraints: nothing polls; a wake costs one short turn; each command level is a session, not a subagent, because subagents die with their parent's turn and can't be talked to.

## Decision

### The tree (§§ 1–3)

- An Agent opts into command by being listed in `Settings.chainAgents`. It must be a 0025 manager on a harness with the § 19 report gate (Claude today). Its sessions are `chain` managers.
- Three levels: one **field marshal** (the only session the operator talks to day to day), **generals**, one per campaign, and **captains**, the workers. A session gains a nullable `parent`; depth is capped at 2 and children at 8 per manager.
- A general's verbs reach only its descendants. The field marshal keeps 0025's fleet-wide list and read, and acts on its subtree and on parentless sessions.
- `chain` managers don't get `flux_ask`, because a blocked manager would stall its subtree. They report `blocked` and end the turn; the answer arrives as an ordinary send.
- Plain 0025 managers and flat sessions behave as today, except for step 1 and the every-session changes listed in the design note's Amends header.

### Routing principles (§§ 4–13)

1. **Every turn carries its provenance**: the sources of the writes it consumed (`operator`, `manager:<id>`, `wake`, `self`). Misattribution is allowed only in the safe direction: more pushes, or one extra routed entry.
2. **Outcomes go to whoever is responsible**: the manager that sent the work, or else the nearest live `chain` ancestor. A turn with `operator` provenance also behaves exactly as today, so the operator is never cut out of their own exchange.
3. **Waking or digest is decided by rules.** Children report `status / needs / next` through `flux_notify`. Asks, blocks, crashes, anything unparseable and a whole subtree going quiet wake the manager. Reports with `needs: none` are digest: from batch work (`report: batch`) they arrive with the next wake or when the batch finishes, within 60 minutes; a manager's own progress reports ride along with its parent's next wake (§ 6). ADR 0047 makes any session's pure progress (an `info` with exactly `needs: none`) digest too.
4. **The inbox is durable and paced.** Entries live in sqlite. A wake is a daemon send to an idle manager, gathered for 5 seconds, at least 2 minutes apart, and never during a live operator conversation.
5. **The phone is the safety valve.** Manager-driven turns reach the phone only by escalation (§§ 10, 11) or through the field marshal's own report.
6. **The operator can always override** (§ 15): an operator hold that managers can't break, and `routing: off` box-wide.
7. **A question to a human is never silent** (§ 19). A silent stop wakes the manager under principle 3, and a Stop hook asks routed sessions for a parseable report before a non-operator turn ends.
8. **Contracts make dependencies event-driven** (§ 21): a published `contract: <path>@<sha>` wakes the general, and dependents start from that commit before the merge.

### The chief of staff is rules first (§ 14)

The brief asked for a Haiku layer to filter children's reports. Daemon rules do that filtering instead, for zero tokens. A model would add only the judgement that an unparseable report is routine, which the rules settle by waking, at the price of one extra wake. The brief's filter-written summary is not provided; the manager reads each child's own report. Haiku is added as a filter only if § 6's counters show the rules aren't enough. Approved by the operator on 2026-11-30.

## Build steps

1. **Step 1 (accepted), for every session.** The design note's step 1 text is the spec. It needs no routing, and ships as several PRs, except that the held-write bundle in the design note's build order is one PR, because none of it is safe alone.
   - `flux_session_answer` answers a child's open ask; open asks show in `flux_sessions_list` and `flux_session_read`; a send to a session with an open ask is refused. A plain 0025 manager answers only sessions it opened.
   - Context size (the prompt size of the last main-agent model call) is shown with an amber mark above 150k and red above 300k, both settings, for Claude and pi. Crossing red pushes once, unless the operator is at the session.
   - Before a Claude session's next turn-starting write over a threshold, the daemon holds the write while the session saves notes to `.flux/state.md` and compacts, once per level, reporting the session `running` throughout. Turns the session starts itself are checked when they end.
2. **Step 2 (accepted):** the routing core (§§ 1–13, 15, 16, 18, 19). It lands behind a daemon constant that refuses `chain` until its last PR, so a release cut partway through routes nothing.
3. **Step 3 (accepted):** the tree replaces the tabs: a drawer on a phone, and a collapsible left sidebar on wide screens.
4. **Later:** the read-only Haiku aide (§ 14) and contracts (§ 21).

## Trade-offs

- **Rules over a model:** predictable, free and testable; an unparseable report costs an extra wake, never a missed one.
- **Sessions over subagents:** each level can be talked to and outlives a turn, at the cost of a resident context, bounded by the caps and the daemon auto-compacting managers (§ 12).
- **Events over timers:** nothing polls, except the escalation backstops and the 60-minute batch flush. A silent stop is caught at once, not after N idle minutes.
- **A Stop-hook gate over a question classifier:** a classifier's miss is exactly the silent question.
- **Nudging before the next write over nudging on idle:** an abandoned session is never woken at cold-cache price to compact. The cost is that a write sometimes waits for one notes turn and a compaction.
- **Holding writes during compaction:** a correction never overtakes what it corrects and the operator gets one push, at the price of the most intricate rules in the design (§ 20).
- **Accepted gaps** are listed in the design note's Consequences.

## Consequences

- Step 1 amends 0008's floor (ask, notify and file-send refused during the compaction sequence), 0017's restart, 0018's session state, 0025's tools (including refusing a manager's close or `/clear` of a session holding an operator write), and 0032's restart and 0034's clear (held writes dropped, the operator's offered back as a draft). Later steps amend more, only if accepted; the design note's Amends header has the detail.
- Protocol changes are additive (protocol § 8), so a cached PWA keeps syncing.
- Migration is opt-in: nothing routes until the operator runs a `chain` Agent.
- Token cost is bounded: a manager wakes at most every 2 minutes, and a runaway trips its breaker.
