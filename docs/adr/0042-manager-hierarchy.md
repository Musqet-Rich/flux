# 0042: Manager hierarchy: a chain of command with event-driven upward routing

Status: proposed, 2026-11-29.

Amends:

- **0025 § 6:** a `chain` manager may open a `chain` manager one level down.
- **0025's reach:** narrowed for `chain` managers only (§ 2).
- **0008's floor:** `chain` sessions don't get `flux_ask`, and the floor prompt's `flux_ask` and "notify done when complete" lines are replaced, for those sessions, by the report-format line (§§ 3, 13).

Plain 0025 managers are unchanged.

## Context

ADR 0025 gave an operator-marked Agent five fleet verbs. The operator still juggles a tab per session, because every child's `ask`, idle and `done` goes to the phone. On a phone the tab strip barely works: it is the narrow scrolling gap between the daemon picker and three buttons.

The goal is one chat with the top manager, which runs the fleet:

- a **field marshal**, the only session the operator talks to day to day;
- **generals**, one per campaign;
- **captains**, the workers.

A tree replaces the tabs whenever the operator wants to look inside.

Three constraints govern every choice:

1. Nothing polls. A session spends tokens only when something needs a decision.
2. A wake costs one short turn.
3. Each command level is a session, not a subagent, because subagents die with their parent's turn and can't be talked to.

## Decision

### The tree

1. **Opt-in, parent link, depth.**
   - **Opt-in.** An Agent opts into command with `chain: true`, which requires `manager: true`. The flag is persisted on the session. The operator can also set it on an idle 0025 manager (`sessions.setChain`, which makes a parentless one the field marshal); like `sessions.restart`, the change closes the idle agent, so all `chain` behaviour (routing, the floor change, scope) starts together at its next message.
   - **One root.** A daemon has at most one non-archived, non-orphaned root `chain` manager, the field marshal.
     - Opening, re-parenting, detaching or setting `chain` that would make a second root is refused. So a general can be re-parented or archived, but not detached.
     - An **orphan** is a general whose field marshal was archived (§ 15).
   - **Parent link.** A session gains a nullable `parent`, through an ADR 0024 migration. `flux_session_open` from a `chain` manager sets the child's parent to the caller. The field marshal may name a `chain` Agent, which opens a general. Nobody else may.
   - **Operator re-parenting.** The operator re-parents from the PWA (`sessions.setParent`, § 17; for a plain 0025 manager this sets `chain` in the same call, closing it the same way, which makes it a general). Converting a 0025 manager either way also adopts the parentless, non-archived sessions it opened, found from the opener now recorded on each session at open (for sessions opened before this ADR, by scanning parentless sessions' `manager.acted` open events), up to the child cap; the rest stay Unassigned with a hint. The operator can also create a session directly under a manager (`sessions.create` gains an optional `parent`), including a general under the field marshal. A `parent` given with a plain 0025 manager Agent is refused.
   - **What every open and re-parent must satisfy:**
     - the parent is a live `chain` manager;
     - no cycle results;
     - managers end up only at depth 0 or 1, and everything else at depth 2 or less;
     - the parent has fewer than 8 non-archived children.

     These limits are constants.

   - **Saved Agents.** The operator saves two `chain` Agents, one for the field marshal and one for generals. The daemon appends the session's depth to the prompt.

2. **Scope.** A general may list, read, send to, close and answer only its descendants. The field marshal keeps 0025's fleet-wide list and read. Its send, close and answer cover its subtree and parentless sessions. The daemon checks every verb against the persisted tree. An answer is also checked against an askId → session map in the ask registry.

3. **Chain managers don't block on asks.** A blocked manager would stop the flow for its whole subtree. So `chain` sessions don't get `flux_ask`. They put questions in `flux_notify blocked` and end the turn, and the answer arrives as an ordinary send from the parent or the operator. Captains keep `flux_ask`.

### Routing

4. **Turn provenance.** Every send is tagged with its source:
   - `operator`;
   - `manager:<id>`;
   - `wake`;
   - `self` (`flux_compact` and other daemon sends).

   **Starting a turn.** A turn edge is `idle` or `ended` → `running`. `waiting_user` → `running`, after an ask is answered, continues the same turn and keeps its provenance. At each turn edge the daemon appends a new `turn.started` event carrying the turn's provenance: the set of sources of the writes it consumes.

   **Writes during a turn.** A write made while a turn is running is added to **that** turn's provenance. That misattributes in the safe direction only: it can add `operator`, which means more pushes, or add a manager, which means one extra routed entry. If the fixture check shows a harness starts a separate turn for each queued message, attribution moves to the turn it starts.

   **Daemon-originated sends** (wakes, and § 12's daemon-sent compact) are written only to a session that is `idle`, or `ended` and not `down`, with **no unconsumed write**. A write counts as consumed once a `turn.started` has carried it, or, for a harness that folds mid-turn writes into the running turn, once that turn's `turn.ended` arrives. A turn end (`turn.ended`, a process exit, a daemon close, restart settling under ADR 0017, or an operator interrupt) discards whatever writes a dead process can no longer consume. So daemon-originated sends never queue behind or fold into anything, and a crashed or restarted session can take wakes again.

   An idle that a restart or a close settles is not routed as `stopped`; § 12 covers it.

   **Clearing.** Provenance is cleared on `turn.ended`, process exit, close or interrupt. An operator interrupt adds `operator` to the current turn first.

   **Answers.** An operator's answer to an escalated ask doesn't change the turn's provenance. The result goes to the manager, which asked for the work.

   **Interrupts.** An operator interrupt is recorded as its own cause before the harness acts. Claude's interrupt kills the process, so the exit that follows is not a crash:
   - it is routed as `stopped` under the operator-provenance rules;
   - it never marks the session `down`;
   - it counts as a turn end for the delivery gate above.

   This takes precedence over every crash rule below. An agent's own `flux_compact` is an ordinary write during its turn, not a daemon-originated send.

   **Quiet.** A session counts as active (not quiet) while it is `running`, holds an open ask, is under an operator hold, or has a background task open (a `task.started` without its `task.ended`). A manager's subtree is quiet when every descendant is quiet and no descendant manager has queued waking entries. The manager's own inbox doesn't count. Every "quiet" test in this ADR uses this definition.

   **Prerequisite, verified against captured fixtures before any build:**
   - how Claude, pi and opencode handle messages queued during a turn, on which the attribution rule and the consumed-write count above depend;
   - that a backgrounded command appears as an open task, on which the quiet test depends.

   Where a harness gives no such signal, its captains are told to wait in the foreground.

5. **Where outcomes go.** For each outcome the daemon takes the first rule that matches. An `ask` is routed when it is raised. The other outcomes become one entry when the turn ends, classified by the last notify in the turn.
   - **Several senders.** If the provenance names more than one live, in-scope `chain` manager, each gets the outcome: waking for an `each` writer and digest for a `batch` writer. All copies share one entry id and say who else received it.
   - **Sender.** If the provenance includes `manager:<id>`, that manager is a live `chain` manager, and its § 2 scope still covers the session, the outcome goes to **that manager's inbox**, whether or not it is an ancestor. If that manager isn't the session's nearest live ancestor, the ancestor gets a digest note, so two managers never act on one captain unknowingly.
   - **Ancestor.** Otherwise, if the session has a live `chain` ancestor and the turn isn't `operator`-only, the outcome goes to the **nearest live ancestor**. That covers a dead sender, a `wake` turn, and a turn the harness started with no write.
   - **Flat.** Otherwise it behaves flat, exactly as today.
   - If the provenance includes `operator`, the outcome also behaves flat (phone and sound as today).
   - An `operator`-only turn in a session with a live `chain` ancestor also leaves a note in the nearest live ancestor's inbox. The note is waking for a `blocked` or `crashed`, and digest otherwise, and it carries the operator's message, clipped to 100 characters. A routed entry from a turn whose provenance includes `operator` carries the same `operator involved` flag and message.

     The flag is informational. The manager carries on with its campaign without contradicting what the operator said, and the daemon enforces the hold-back with an **operator hold** on the session.
     - **Starts** when the operator sends to it or interrupts it.
     - **Ends**, for a hold started by a send, 2 minutes after the operator's last turn there ends.
     - **Ends**, for a hold started by an interrupt, only when the operator sends to that session or to its manager, or taps "release" on its tree row. It shows as a **held** chip and never lapses by itself; after 2 hours unreleased, one reminder push.
     - **While it lasts**, a manager's `flux_session_send`, `flux_session_close` or `flux_ask_answer` to that session is refused with `operator_active`, and `flux_sessions_list` shows the hold.
     - **On a manager**, deliveries to it also pause. Its routed asks go straight to the phone, and its other waking entries wait on the `stuck` clock.
     - **When it ends**, one waking note goes to every manager refused during it and to the manager whose work the operator interrupted. The note carries the operator's message, or "released by operator".
     - An interrupted turn's own `stopped` is only a digest note and pushes nothing, so no manager can restart the work the operator just stopped. So a nudge from the operator never leaves the manager with a stale picture.

   - `self` turns route and push nothing.
   - **`stopped`** means idle without a `done`/`blocked`. For a `chain` manager it is produced only when the turn also leaves its whole subtree quiet (nothing running, no open asks, no queued entries), which is a stalled campaign.
   - **`crashed`** means `running` → `ended`.
   - **When a manager can act.** An `ask` is deliverable at once, because the child is blocked on it. Every other routed outcome becomes deliverable when its turn ends, so a manager never acts on a session that is still running.
   - **Live** means neither archived nor `down` (§ 10). `notify info` is only logged.

6. **Waking or digest: the chief of staff, as rules (§ 14).**
   - **The report.** Routed children get an appended line: report through `flux_notify`, with the summary as `status: … / needs: … / next: …`. The daemon parses `needs:` from the **notify summary only**.
   - **Who chooses digest.** The manager does, per send: `flux_session_send` takes `report`, and `flux_session_open` takes it to set the child's default. Both take `report: 'each' | 'batch'`, default `each`. A manager uses `batch` for parallel work where it only cares once the batch is done.
   - **Digest:**
     - a `done` with exactly `needs: none` from a `batch` send;
     - a `done` with exactly `needs: none` from a `wake` turn, which is how generals report progress to the field marshal;
     - notes.

     **Completion is structural.** A manager's `done` from a turn that ends with its whole subtree quiet (no descendant running, no open asks, nothing queued) is waking for its parent, whatever `needs:` says. **Late completion.** The quiet test is re-run whenever a subtree becomes quiet, whatever caused it: any turn end, a hold ending, or a task ending. If the manager's last turn ended with a `done` that still sits as a digest in its parent's inbox, that entry is promoted to waking. If the last turn ended with no notify, `stopped` is produced then. A finished campaign therefore always reaches the field marshal.

     Classification happens when the turn ends, and the last notify in the turn is the one that counts. A turn that matches both the digest and the waking lists wakes. When a turn carries both an `each` send and a `batch` send, `each` wins.

   - **Waking:**
     - every `ask`, `blocked`, `crashed` and `restarted`;
     - every `done` from an `each` send;
     - any `needs:` other than `none`;
     - any report missing or unparseable, which includes every `stopped`.

     When unsure, wake.

   - **When the digest flushes.** Digest entries ride along with the next delivery. On their own they flush when:
     - **a batch finishes:** each `batch` send tags its child with the sender's current batch, which runs from one flush to the next, and the batch's dones flush once none of its children is `running` or holding an open ask;
     - **a `batch` done ages out:** the oldest is 60 minutes old.

     **Generals' progress dones** never flush by age. They flush when the manager's whole subtree goes quiet through a turn that wasn't `operator`-only.

     **Storm-demoted entries** flush when their storm window ends.

     **Notes**, and anything raised by an operator action (an operator turn, archive, detach), never trigger a flush. They only ride along with the next real delivery, so an operator poking a finished campaign spends no manager tokens. Nor does the field marshal wake hourly just to read progress.

   - **Trust.** `needs: none` is the child's self-report. Flux trusts it the way it trusts a worker's `done` today, and checking the work (CI, review) stays the manager's job when it reads the digest.
   - **Counters.** The daemon counts unparseable reports per Agent, and digest deliveries after which the manager acted on a reported child in the same turn. These are the evidence for or against a Haiku layer.

### Delivery

7. **The inbox.** Entries live in sqlite, inserted in the same transaction as the routed event.
   - **When.** A delivery is a daemon-originated `wake` send (§ 4), so its target is `idle`, or `ended` and not `down`, where the send respawns it with resume. Not while the parent is under an operator hold (§ 5), nor while its harness's last `rate_limit` shows a window at utilisation 1 before that window's `resetsAt`.
   - **Pacing.**
     - The first waking entry waits 5 seconds, so a burst lands together.
     - Later deliveries are at least 2 minutes apart.
     - An operator turn on a manager counts as a delivery for pacing, so no wake or daemon compact interrupts a live conversation; pending entries ride along with the operator's next message instead.
     - Escalation clocks and last call are unaffected.
     - When a compact and a wake are both due, the compact goes first.
   - **Riding along.** When the operator sends to an idle parent, pending entries go ahead of the operator's text in the same turn. They are logged as a `wake` event, and the operator's `msg.user` holds only the operator's text.
   - **Entry states.** Entries move `queued` → `in_flight`, bound to the next `running` → `turn.ended` pair, → `delivered`.
     - **Delivered** requires that turn to end without error: `stopReason` is not an error or a usage limit.
     - **Back to `queued`** on an errored turn, a crash or a restart, with a failure count.
     - **Escalation** after 15 minutes `in_flight` (§ 10), except for entries riding along with an operator turn, since the operator is present.
     - **Operator interrupt:** digest entries count as delivered, because the operator took over. Asks and waking entries go back to `queued` and ride along with the operator's next message.
   - **Duplicates.** Delivery is at-least-once. Entry ids are in the text so a manager that records them can skip repeats, and nothing stronger is promised.
   - **Coalescing.** For each child, the inbox keeps open asks plus one `queued` state entry: the **newest**. It carries a one-line history of what it superseded ("crashed 10:02 → done 10:20"), and the superseded ids are listed on the `wake` event. It stays waking if anything it superseded was waking. `in_flight` entries are never touched.
   - **Rendering.** In the PWA, a wake turn's wake text and tool activity render as one collapsed row ("Woke for 3 reports"), so wake turns don't crowd the operator's chat with the field marshal. The turn's `notify` renders as a normal row outside it, and so does its final reply when the turn has a notify. From the operator's first message onwards the turn renders expanded. So the field marshal's own questions and the operator's exchanges are never hidden.

8. **The wake text.** A header line:

   ```
   [flux wake] <n> entries; context <k> tokens
   ```

   Then one line per entry:

   ```
   [flux] <entry id> <child id> "<title>" <kind>: <text>
   ```
   - `text` is the question and options, the report, or for `stopped` the last 500 characters of the last reply.
   - It is flattened, capped at 600 characters, and any `[flux` inside it is escaped.
   - `chain` managers get appended lines covering the format, that wakes come from subordinates and not from the operator, `flux_ask_answer`, and ending the turn once acted.
   - `flux_session_read` gains `brief: true`, which returns the last report only, at most 600 characters.
   - Opencode has no appended-prompt path, and an adopted session's process may already be running, so in both cases the line is prefixed to the first routed send. Routing applies at once.

9. **Answering down the chain.** `flux_ask_answer(target, askId, answer)` answers through the registry, with `ask.answered.by: 'manager'` and the manager's id. The first answer wins, and a late call gets `already_answered`. An ask settled any other way (by the operator, another manager, a timeout, an abort or a restart) drops its entry and leaves a digest note.

### Failure

10. **Escalation, the safety valve.**
    - **Stuck.** A waking entry goes to the phone if it has been `queued` for 10 minutes since it became deliverable (or 30 minutes since it arrived, whichever comes first), `in_flight` for 15, or has failed delivery 3 times. Time spent held by a rate limit doesn't count. A rate-limit hold of over 10 minutes pushes once, as `rate_limited`.
    - **Last call for asks.** Any routed ask still unanswered at the later of (its timeout minus 5 minutes) and (80% of its timeout) goes to the phone, whatever the chain is doing.
    - **The entry leaves the inbox.** Escalation moves the entry to `escalated`. The manager's next wake carries a one-line note ("escalated to operator at 10:12"), so the operator and the manager never both act on it unknowingly.
    - **Pushes.** An escalated `crashed` pushes under `notifyOnIdle`, which is new, since a flat crash doesn't push today. The first escalation pushes at once, and later ones within a minute are folded into one follow-up. Each follows the notify setting the original event would have used if flat, and is logged as `escalated`, with reason `stuck`, `last_call`, `rate_limited`, `parent_down` or `storm`.
    - **Down managers.** A manager whose process exits during a wake turn, other than an exit the daemon itself caused (archive, restart, stop, self-update) or an operator interrupt, is marked `down`. Its entries go to the next live ancestor, with one `crashed` entry naming it, or push as `parent_down` if there is none. The daemon doesn't respawn a `down` manager for wakes. The mark clears when an operator or parent send to it completes a turn.

11. **Storms and runaway cost.**
    - **Per child.** A child is looping or flailing if, within a rolling 60 minutes, either:
      - more than 20 waking entries from it are delivered, asks included; or
      - 3 consecutive entries from it are identical.

      A busy captain on 5-minute tasks stays under 20. For the rest of the window:
      - its asks go straight to the phone;
      - its other waking entries drop to digest;
      - the parent gets one note, and the phone one `storm` push.

    - **Per manager.** More than 24 wake turns in a rolling 60 minutes trips that manager's breaker. The § 7 pacing caps any manager at 30 an hour, and a busy general on sequential work runs about 15–20, so normal load doesn't trip it. The field marshal wakes less: generals' progress is digest, and only decisions and finished campaigns wake it.
      - Deliveries to it pause.
      - Its waking entries escalate only through the breaker, never also as `stuck`, in one batched push 10 minutes after the trip and then at most hourly.
      - One `storm` push per episode says so, and its tree row shows a **paused** chip.
      - Only the operator resets it, by sending to that manager or tapping "resume" on the row. A reset also clears the rolling count.
      - Riding-along turns don't count, since the operator is present.
    - So a runaway manager is stopped after at most 24 wakes (a loop between two managers costs both, and the per-child rule usually stops it first), about $11 at the measured cold price (§ 14), or up to about $19 if every turn was a long one, and then stays stopped. A quiet manager spends nothing.

12. **Restarts and compaction.**
    - **Restarts.** At start, alongside ADR 0017's settling, the daemon:
      - aborts open asks and drops their entries;
      - writes one waking `restarted` entry per manager whose routed work was interrupted mid-turn;
      - tells a manager that was itself interrupted about its own children through its own entry, while its parent gets only a digest note ("general X restarted; resuming its own captains"), so no two levels resume the same captain;
      - re-arms clocks from the entries' timestamps.
    - **Compaction.** After any `chain` manager turn ends above 100k tokens of context, the daemon sends a `self` `/compact` (§ 4), on harnesses that have one (Claude today). The notes file carries what compaction drops.

### The operator

13. **Phone and sound.** The notifier is the single judge. It decides before the broadcast and stamps `alert: true` on the live frame of every event that **qualifies** under the settings, whether or not a push subscription exists. The stamp for a `notify` is decided from the turn's provenance at the moment of the notify. If the operator joins the turn afterwards, the idle at its end carries the stamp under `operator` provenance. The PWA's in-app sound rings on that stamp alone, and replayed history never rings. Against a daemon too old to stamp, which the PWA detects from `hello.version`, it falls back to today's rule.
    - A turn with any `operator` provenance qualifies as today under `notifyOnAsk`, `notifyOnIdle` and `notifyOnDone`.
    - A purely manager-driven or wake turn in a routed session qualifies only through escalation.
    - The field marshal reports in the same `status / needs / next` format.
      - Its `blocked` qualifies under `notifyOnDone`, as today.
      - Its `done` qualifies only from a turn with `operator` provenance, or when `needs:` is not `none`. So a finished campaign reaches the phone only if the field marshal judges it worth telling the operator, or when the whole tree has stopped.

      - **Relays.** When a field marshal turn with `operator` provenance sends to session X, its next wake turn that carries an entry from X's subtree is treated as `operator`-involved: it qualifies as today and renders expanded. So an answer the operator asked for always comes back to them. Such entries skip the operator hold started by that send, and pacing, keeping only the 5-second burst wait.

      That is how product, money and risk decisions reach the phone, enforced by the daemon rather than by the prompt. For `chain` sessions, the harness floor's "notify done when complete" line is replaced by the report-format line.

    - A field marshal wake turn that carried at least one waking entry, and ends with its whole tree quiet, always qualifies, notify or not: "everything has stopped". Otherwise its wake turns push no idle.
    - There is no per-session "keep this one on my phone" setting. Detaching does that.

14. **The chief of staff is daemon rules first, and a Haiku model only if the § 6 counters earn it.** This departs from the brief, which asked for a Haiku layer, so the operator should approve it explicitly.

    One part of the brief is not provided: a summary written by the filter. The manager reads each child's own fixed-format report instead, which is already short.

    Sections 6, 7 and 11 already do the rest of what was asked, as rules, for zero tokens:
    - filtering, batching and folding routine `done`s into a digest the manager chose;
    - waking for asks, blocks and anything ambiguous;
    - escalating when unsure, because an unparseable report wakes.

    A model would add one judgement: deciding that a report the rules would wake on, only because it is unparseable, is in fact routine. The rules settle that case by waking, at the price of one extra manager wake.

    **Forms weighed:**

    | form                                                                            | cost per event                                       | latency per event                                 | state                                   | audit                       | verdict                                                                                        |
    | ------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------- | --------------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------- |
    | Daemon rules                                                                    | 0                                                    | none beyond the § 7 pacing that every form shares | the inbox                               | `routed`/`wake` events      | **chosen**                                                                                     |
    | Stateless Haiku call by the daemon (tool-less, about 5k-token prompt, JSON out) | ≈ $0.001                                             | +3–10 s                                           | none: it sees the entry                 | one decision event per call | the later option                                                                               |
    | Persistent Haiku Flux session per manager                                       | ≈ $0.001–0.003 per turn, plus a worktree and process | +a turn                                           | its own context, which needs compaction | its own tab                 | rejected: a second inbox to keep healthy                                                       |
    | Subagent spawned by the manager                                                 | —                                                    | —                                                 | —                                       | —                           | rejected: it exists only inside the manager's turn, so the manager is already awake and paying |

    **If built later, its powers are bounded by construction.** It sees only entries that are waking solely because they are unparseable. It may only demote one to digest. It can never touch an ask, a block or a crash, never answers and never sends. Demoted entries get the 60-minute age flush, so its worst case is a delay of up to 60 minutes on a `done`, and every call is logged.

    **Measured.** The real manager session on this box (`1dd6289b`) shows, across its 15 turns, re-priced at Opus 5.5 rates from the logged `usage`:
    - 42–108k tokens per model call;
    - 1–12 calls per turn;
    - up to 4.3k output tokens;
    - a median of **$0.105** per turn warm, and a mean of $0.14;
    - about **$0.47** cold, which adds a cache write of the context at $5 per Mtok.

    Cold is the normal case (the harness, not Flux, chooses the cache lifetime): wakes are 12–20 minutes apart at 3–5 an hour, beyond a 5-minute cache. On a subscription the same ratios apply to rate-window usage instead of dollars. Take a general with 8 captains, 10 entries an hour, and parallel work sent as `batch` so that 7 entries are clean dones:

    | approach                                          | wakes/h                                 | cost/h, cold | cost/h, warm |
    | ------------------------------------------------- | --------------------------------------- | ------------ | ------------ |
    | Wake on every entry                               | 10                                      | $4.70        | $1.05        |
    | Rules (3 waking entries, plus 0–2 digest flushes) | 3–5                                     | $1.41–2.35   | $0.32–0.53   |
    | Rules plus Haiku demoter                          | 3–5, fewer only for unparseable reports | +$0.01       | +$0.01       |

    The rules save 50–70%, but only where managers mark parallel work `batch`. Sequential work wakes on each `done` by design, because the next step needs a decision. The Haiku layer saves wakes only for unparseable reports. If the counters show about 3 an hour per general, that is about $1.40 an hour cold, which is the signal to build it.

    Three turns in the measured session exceeded 100k tokens per call. That is why § 12 compacts at 100k.

    **Where Haiku clearly pays now is the aide.** The operator has shown that a Haiku subagent inherits the `flux-manager` tools: a read-only aide checked a lane and returned 5 lines from a 43k-token investigation.
    - Read by the manager itself, those 43k tokens cost about $0.22 as a cache write. They then add about $0.21 to every later cold wake (re-written to cache), or about $0.026 to a warm 3-call turn, until compaction.
    - Through the aide they cost a few cents, and the manager's context grows by 5 lines.
    - **Its powers stay within the brief.** Flux ships the aide as a subagent definition, passed to Claude `chain` sessions at spawn (not written into the worktree; pi and opencode managers have no aide), whose tools allowlist is read-only: file read and search, `flux_sessions_list`, and `flux_session_read`. It cannot send, close, open or answer.
    - **Audit limit.** Its calls share the manager's MCP server, so they are logged as the manager's. The allowlist, not the audit trail, is what keeps it read-only.

15. **Override.** The operator can type into any tab, answer any ask, re-parent any session, detach any non-manager, and archive any session. Two kinds of entry are affected by these changes: entries a session **holds** as a manager (its inbox), and entries **about** it, which sit in its manager's inbox.
    - **Unarchiving** a session that would make a second root brings it back as a non-chain session, and any orphans pointing at it stay orphans. A child whose parent is archived goes to Unassigned.
    - **Archiving the field marshal:**
      - its inbox escalates as `parent_down`;
      - its generals become orphans: they keep `parent` pointing at the archived field marshal (which is how the daemon tells them from a root), push to the phone under § 13's field-marshal rules, and still manage their captains;
      - a new field marshal may then be opened, and adopts the orphans through "Report to…".
    - **Archiving a general:**
      - its inbox moves to the next live ancestor;
      - its children are re-parented to that ancestor in creation order (logged as `routed`), and the rest go to Unassigned with a "was under X" hint when there is no ancestor or it runs out of room;
      - entries about it are dropped with a note.
    - **Detaching or archiving a non-manager** drops entries about it, and leaves a note. Its own open asks then behave flat.
    - **`routing: off`** is a global setting. It does the same box-wide (asks and waking entries push now; queued digest entries are dropped with a log line) and returns the box to flat notifications. Turning it back on routes only new events.

16. **Audit.**
    - **Child's log:** `routed` (target, entry id, waking or digest), `escalated` (why), and `manager.acted` for each verb used on it, including `answer`.
    - **Parent's log:** `wake`, with the entry ids it carried and those it superseded.

    Every suppression and every merge is therefore visible.

### Navigation (PWA, core, ships with routing)

17. **On a phone, the field marshal is home and a tree replaces the tabs.**
    - **Header.** Below 768 px wide, the header is three things:
      - a **tree button** top left, badged with the number of sessions needing the operator;
      - the open session's **title and state dot**, which opens the tree when tapped;
      - the runner, help and settings buttons, as today.

      The daemon picker moves into the tree's header, since a daemon is the root of its tree. The tab strip is gone on narrow screens.

    - **Home.** Launch and the tree's top "Home" row open the field marshal, if there is one. A notification still opens the session it is about.
    - **The tree is a left drawer**, full height and 85% wide, opened from the button. There is no edge swipe, because that collides with the browser's back gesture.
      - A drawer, not a bottom sheet, because a tall list wants the full height and a sheet fights the composer and keyboard.
      - Its header has the daemon picker and a **New session** button, and its foot links to Archived.
      - Tapping a row opens that session and closes the drawer.
      - On wide screens the tab strip stays in its current order (tabs never move under the thumb), and the tree button sits left of it.
    - **Each row** shows:
      - the session's role (marshal, general, captain) by indentation and an icon;
      - its title;
      - its unread count;
      - the last report's `status:` on one line;
      - one state chip.
    - **State chips:**
      - **needs you:** any of these that reached the operator, flat or escalated: an open ask, a `blocked`, a `crashed`, or a field-marshal `done` with a `needs:` other than `none`;
      - **with manager:** routed and pending, shown subdued;
      - running;
      - idle;
      - crashed;
      - down;
      - paused (breaker tripped, § 11);
      - held (operator hold, § 5).

      **When "needs you" clears:** for any session, on its next turn with `operator` provenance, or its next `done`/`blocked`. For a routed session it also clears on the next send from its manager. A crashed session clears on its next `running`. The daemon computes the chip and the line and sends them on `SessionSummary` (`attention`, `lastStatus`), and keeps them current with two new events: `session.attention` and `session.parent` (carrying `parent`, `chain` and `down`). So the PWA never re-derives routing, and a re-parent on one device shows on the others. Audit rows (`routed`, `escalated`, `manager.acted`, `wake`, `turn.started`) and anything inside a collapsed wake row don't count as unread, so the daemon sends an `unread`-eligible seq on `SessionSummary` rather than the PWA counting raw seqs.

    - **Chip precedence**, when several apply: needs you, then down, then crashed, then paused, then held, then with manager, then running, then idle.
    - **Order and folding.** Rows keep a stable creation order. Generals fold. A folded general shows counts ("3 running · 1 needs you"), and branches holding a "needs you" open on their own.
    - **Orphaned generals** (§ 15) head their own branch under Unassigned, with their captains nested beneath, until a new field marshal adopts them.
    - **Flat sessions during migration** sit under an **Unassigned** heading below the tree, in today's order. That includes help sessions and plain 0025 managers. Each row's menu offers "Report to…". It lists the live `chain` managers with room and calls `sessions.setParent`. A plain 0025 manager's row offers it as "Make a general under…". An orphaned general's row offers it too, listing only the field marshal. With no `chain` manager, the drawer is simply today's session list, vertical, which is already better than the strip on a phone.
    - **Archived sessions** stay on the archived screen.

18. **Manager discipline is a role convention.** The role tells managers to:
    - keep campaign state in a notes file, recording delivered entry ids;
    - end each wake turn as read, act, log and stop;
    - use `flux_session_read brief` first;
    - send investigations to the aide;
    - close finished captains, since each manager has room for 8;
    - mark parallel work, and work queues, `batch`;
    - for the field marshal, reach the operator through `flux_notify`;
    - for generals:
      - hand external waits (CI, review bots) to a captain, which waits on a small context of its own, much cheaper than a manager wake, rather than ending with nothing running;
      - send `done` only when a phase is complete, not after each dispatch;
      - relay an operator's answer to a captain's ask promptly, since last call is only the backstop.

## Consequences

- Migration is opt-in. Nothing routes until the operator runs a `chain` Agent. Existing sessions keep a null `parent` and appear under Unassigned. Adoption is one "Report to…" per session until a bulk action exists.
- Protocol, in `packages/protocol` first, with `docs/protocol.md`:
  - **Agent and session:** `AgentSpec.chain`; `SessionSummary.parent`, `chain`, `down`, `attention` (which also carries `held` and `paused`), `lastStatus` and `unreadSeq`; `sessions.setParent`, `sessions.setChain` and `sessions.release` (which also clears a tripped breaker); the events `session.attention` and `session.parent`.
  - **Messages and answers:** the `turn.started` event carrying provenance; `ask.answered.by: 'manager'` with the manager's id; `answer` in `manager.acted`'s action union.
  - **New events:** `wake`, `routed` (entry kinds including `restarted` and notes) and `escalated`.
  - **Notifications and settings:** the live-frame `alert` stamp; `routing` in the settings keys.
  - **Manager tools:** `flux_ask_answer`; `report` on `flux_session_send` and `flux_session_open`; `flux_session_read`'s `brief`.
- New state: the `parent`, `chain` and `down` columns and the inbox table, through ADR 0024 migrations.
- Token cost is bounded. A manager wakes for decisions, uncertainty and completions it asked to hear about, never more than every 2 minutes. A runaway manager trips its breaker after 24 wakes.
- Rollout: a cached PWA that predates the `alert` stamp, talking to a new daemon, rings as today until it reloads.
- Accepted gaps:
  - a `batch` child's clean `needs: none` that hides a real problem is seen when its batch finishes, or within 60 minutes;
  - duplicate actions after a failed wake, or after a long wake turn escalates while still working, are possible;
  - a captain's ask relayed up as `blocked` can push twice, once relayed and once at last call; `already_answered` makes the second harmless;
  - the aide's reads are logged as its manager's.
- Out of scope, each a later step:
  - bulk re-parenting;
  - managers adopting sessions;
  - a per-session phone override;
  - suppressing escalation pushes while the operator has the session open;
  - cross-box hierarchies;
  - depth beyond 2;
  - configurable limits;
  - the Haiku demoter in § 14.
