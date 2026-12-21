# 0055: Any notify passes the report gate, and so does a turn pausing to compact

Status: Superseded by 0063. Was accepted, 2026-12-05; § 4 amended 2026-12-07 (a `/compact` pauses a turn only when it is the agent's own, by `msg.user.from`). Amends ADR 0042 § 19 ("What passes" and "Exempt turns"). Raised by the field marshal from a day of running captains under the gate.

## Context

ADR 0042 § 19's report gate blocks a gated turn once when it has no passing report. A captain passed on a `done`, a `blocked`, an ask or an `info` whose `needs:` asks something (any parseable `info` with a background task open); a manager passed on a `done`, a `blocked` or a parseable `info`. Parseable meant the summary splits into `status / needs / next` with `/` or line breaks.

On 2026-12-05 the field marshal's own transcript shows 14 blocked stops. Nearly all followed a turn that had already sent a `flux_notify` the gate did not count: an `info` written with `|` between its parts, or as prose, and captains sending `info` with `needs: none` while they waited on a critic or CI. The model had reported; the gate asked again, cost an extra call, and taught nothing, since the second stop always passes.

Two more frictions were reported with it:

- A turn that calls `flux_compact` and stops so the compaction can run was blocked when it sent no notify. The pause is the agent's own, at a boundary it chose, and the gate's text pushed it into a notify that said nothing.
- The field marshal reported being blocked while answering the operator. Turns with `operator` provenance are already exempt. The transcript's 25 turns that carried a wake and the operator's words in one prompt (Claude runs writes queued behind a turn together) show no block, and provenance gives such a turn both sources when the writes were still pending at the earlier turn's end. No change is made for it; a test pins the behaviour.

## Decision

1. **Any `flux_notify` in the turn passes the gate**, for captains and managers alike, whatever its level and whether or not its summary parses. A captain's ask still passes; a manager has no ask.
2. **The background-task rule goes.** It only widened what a captain could pass on, and (1) covers it, so the hook no longer reads `background_tasks` and `stop.check` no longer carries it.
3. **A turn whose agent called `flux_compact` passes** with no notify, a trailing question included: the supervisor marks the turn paused when the call arrives, whether its `/compact` is sent or a nudge sequence takes it, and the mark lasts until the turn ends (an auto-compaction inside the turn does not clear it).
4. **The router treats such a turn's missing report as digest.** A turn that is not `{self}` and logs a `/compact` the agent sent itself (`msg.user.from` is `self`) is paused; with no notify and no trailing question its `stopped` wakes no one, since the agent reports after the compaction, and on the field marshal's or an orphan's wake turn it pushes nothing to the phone. A manager's `/compact` sent as a harness-started turn opens can land inside it, and the operator's or a held one inside a running turn; each names its sender, so none pauses it (amended 2026-12-07, friction 2(i)). A question still wakes. A `/compact` a nudge sequence takes is not logged, so the router cannot see that pause; its turn routes as an unreported one.
5. **Unchanged:** the exemptions for `operator` and `{self}` turns, the trailing-question block (a question after the last notify, with no ask after it and no notify whose `needs:` is not `none`), the block-once rule, the per-role texts, and how the router reads a notify (an unparseable summary still routes as it did, and an unreported turn is still `stopped`, waking unless (4) applies).

## Consequences

- The gate now checks that a report was made, not its shape. The format is still taught by the prompt and still matters downstream: an `info` that does not parse cannot be read as `needs: none`, so it routes as it did before this ADR.
- A captain may end on an `info` with `needs: none` while it waits on a background task, CI or a review, without being pushed into a `blocked`.
- Before this ADR a compacting turn was blocked once and the agent usually sent an `info` with `needs: none`, which is digest. (4) keeps that quiet without the extra call: the turn is a digest `stopped`.
- An unparseable notify now passes the gate but still wakes the manager, where the block used to make the agent rewrite it. That is the trade: one extra wake for a garbled report against an extra model call on every one.
- The `stop-hook-tasks` fixture now backs only the idle lane's reading of open tasks (`open-tasks.ts`), not a gate rule.
