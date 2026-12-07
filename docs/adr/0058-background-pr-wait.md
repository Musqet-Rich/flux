# 0058: A background PR wait wakes the session itself, which waits on the PR meanwhile

Status: accepted, 2026-12-05. Amends ADR 0045 (the Flux PR tools) and ADR 0042 §§ 5, 6, 17 and 22 R4. Raised by the field marshal (friction Mac 2, Mac 3).

## Context

`flux_pr_wait` (ADR 0045) blocks the agent's turn for up to 60 minutes. A captain whose PR waits on CI, a review or a merge has two choices, and both are bad. It can hold the turn open, then wait again, which spends turns and keeps it "running" for hours. Or it can end the turn and hope something wakes it. Nothing will: the poller logs `pr.changed` to its log, but a log row starts no turn. Meanwhile its parent sees the quiet session as stalled. A `stopped` with no report wakes the manager (ADR 0047 keeps that as the safety net), the idle lane (§ 22 R4) wakes it again later, and a late completion does the same. So the manager spends turns checking on a session that is only waiting for GitHub.

## Decision

1. **`flux_pr_wait` takes `background: true`.** The call returns at once, saying what it watches and until when. The daemon keeps the wait: the same `until` and `sha`, judged by the same rules as a blocking wait (`pr-control.ts`, `pr-wait-met.ts`).
   - In the background, `timeoutMinutes` defaults to 60 and can be up to 1440 (24 hours).
   - A blocking wait keeps a ceiling, and a blocking call asking for more is refused (`bad_params`). The ceiling was 60 minutes; #270 lowered it to 25, below Claude Code's 30-minute MCP idle cut-off.
   - The session is added as an owner of the PR on the watch list, as for any wait.
   - Amended 2026-12-05 (friction 16): a blocking wait is capped at 25 minutes, below Claude Code's 30-minute MCP idle timeout; the server also sends MCP progress notifications while any call runs.
2. **One background wait per session and PR; the latest wins.** Asking again for the same PR replaces the pending wait (its `until`, `sha` and deadline). A session can hold up to 10 pending background waits; an eleventh is refused (`conflict`).
3. **When the wait ends, the session is told by a send of its own.** The wait can end because its condition was met, because the PR ended another way (`ended`, `stuck`, `moved`, `no_checks`, `gone`, `refused`, `told`), because no one is watching the PR any more (`unwatched`), or because the deadline passed (`timeout`). In every case the daemon sends the session one message, in the same words the blocking call would have returned, opening "Background wait on <repo>#<n> ended: …". The send's source is the new `pr`.
   - The `pr` source is not `self`: the turn it starts routes like any non-operator turn (ADR 0042 § 5's `ancestor` plan), so its `done` or `blocked` reaches the parent and § 19's report gate applies.
   - Like a manager's send, it joins a running turn on a harness that folds writes, and is held during a nudge sequence (§ 20).
   - An archived or deleted session is skipped, and its wait dropped.
   - A send that fails is logged on the daemon's console and the wait dropped; the agent still has the PR's `pr.changed` rows in its log.
4. **The wait outlives a daemon restart.** It is kept in a `pr_wake` table: session, repo, number, `until`, `sha`, when it began and its deadline. On start, after the poller, each kept wait runs again with `since` set to when it began (ADR 0045's re-issued wait, `pr-wait-since.ts`), so a change that came while the daemon was down still counts. A wait whose deadline passed while the daemon was down gets one look, then ends. A daemon stopping mid-wait keeps the row and tells the session nothing.
5. **While a background wait is pending, the session is waiting on that PR, which wakes no one by itself.** The pending wait changes four outcomes, each from waking to digest:
   - a turn with no report (§ 6, `none`), as a turn paused to compact already is (ADR 0055);
   - a manager's quiet-subtree `stopped` (§ 5): still written, but as digest unless it asks a new question;
   - the idle lane's entry (§ 22 R4), at the turn's end or later;
   - a late completion's `stopped` (§ 6). A late `done` still wakes.
     A `blocked`, a `needs:`, a new trailing question, a `done` and a crash wake as before: waiting on a PR is no reason to hide a question or the end of the work. Pure progress was digest already (ADR 0047). The wait's own send then gives the session a turn, whose report routes as usual.
6. **The tree shows it.** `SessionSummary` gains `prWait?: number`: the number of the pending background wait with the earliest deadline. The attention chip (§ 17) gains `waiting_on_pr`, ranked just below `running` and above `idle`: a session at work shows `running`, and one sitting idle on a PR shows the wait. The app labels it "waiting on PR #<n>". The tree is told when a background wait starts or ends.
7. **Unchanged:** the blocking `flux_pr_wait` and its outcomes, `flux_pr_status`, the poller, the § 19 report gate, and the routing of every turn's report.

## Consequences

- A captain can open a PR, ask to be woken when it merges, report "waiting on #N", and end its turn. Its manager is not woken until the PR moves or the captain needs something.
- The daemon may now start a turn in a session that no operator or manager wrote to. Each such turn is one PR's news, bounded by the 10-wait limit and the 24-hour deadline, and audited by its `msg.user` row with the `pr` source.
- A session that never ends a pending wait (it forgets it asked) is still woken by the deadline, at most 24 hours later. Until then its quiet turns stay digest: the parent sees them in its next wake's digest and the tree's chip, rather than being woken by each.
- `pr` joins the turn provenance sources (`operator`, `manager:<id>`, `wake`, `self`). Held writes keep their sender across a self-update, so a held `pr` write keeps its source too. After any other restart a held `pr` write is dropped like every held write (ADR 0042 § 20), but it is logged on the daemon's console rather than named in the `restarted` push, as no one can send it again; the session's log still has the PR's `pr.changed` rows. (Amended 2026-12-05, friction 10 follow-up (ii).)
