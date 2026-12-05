# 0049: When the operator wrote, the reply is the status

Status: accepted, 2026-12-05. Amends ADR 0042 §§ 5, 13 and 19 (detail in `docs/design/manager-hierarchy.md`). Numbers 0046 to 0048 are taken by sibling work.

## Context

Field marshals reported that every reply to the operator had to end with `flux_notify`, and that a question in the reply forced a second notify. Each costs a tool call on a plain chat turn.

The daemon was not forcing this. The report gate (§ 19's Stop hook) already exempts any turn with `operator` provenance, and the live log on the operator's box shows it: all 13 `Stop hook feedback` blocks were on wake, manager-sent or self-started turns (a background task ending), none on an operator turn. The pressure came from two other places:

1. **The prompts.** The Flux prompt for every harness said "call flux_notify with level done when the task is complete", and the chain prompt told the field marshal to "reach the operator through flux_notify". On the field marshal's operator turns in the log, 12 of 23 sent a notify, nearly all a quiet `info` status line that pushed nothing.
2. **The phone.** A turn that ended with no `done` or `blocked` pushed only "Agent finished", under `notifyOnIdle`, which is often off (it is off on the operator's own box). So an agent had to notify to be sure the operator heard the answer. A trailing question on an operator turn was not pushed at all: § 19's trailing-question rule only pushes on a field marshal's wake turn.

## Decision

1. **The reply is the status.** A turn whose sources include `operator` needs no notify. The sources are read live from the supervisor at the turn's `turn.ended`, since a write folded into a running turn is not in its logged `turn.started`. If the turn ends with a reply and pushed no report of its own (no `done` or `blocked`, and no notify or turn end that qualified for a push), its idle push carries the reply instead of "Agent finished" (`operator-reply.ts`, read by `create-notifier.ts`):
   - When the reply ends on a question (§ 19's trailing-question test), the push carries that line, typed `ask` ("Agent needs you"). It qualifies under `notifyOnAsk` or `notifyOnDone`, as a field marshal's question does. This one push is the only raise. The field marshal's `pending` mark still records the question, so a later restatement is a repeat.
   - Otherwise the push carries the start of the reply, typed `notify` ("Agent update"), under `notifyOnDone`, as the `done` it stands for.
   - Both are clipped to 200 characters and carry the idle's context note. When neither toggle lets the push through, the idle falls back to today's rule. Both types already exist, so the service worker and protocol are unchanged.
2. **Only where the phone rule leaves the idle flat.** A routed child (live `chain` ancestor) still never pushes itself (§ 22). For one, the reply counts as a `done` in § 5's operator-only note: one that ends asking nothing with no `done` wakes an armed ancestor once and spends the arm, as a `done` would. A trailing question there still wakes as a `needs`, which is that session's one raise.
3. **Unattended turns are unchanged.** Wake, manager-sent and self-started turns still need a report. The Stop hook blocks them exactly as before, and `blocked` and `needs:` remain the path for real decisions on any turn.
4. **The prompts say so.** The Flux prompt (Claude, pi, opencode) keeps "done / blocked" for turns nobody is watching, and adds: "When you are answering the operator's own message, your reply is the status: you need no flux_notify, and a question in it reaches the operator." The chain prompt adds the same line to the field marshal's role, and tells a routed child that its reply is the report unless it is blocked.

## Consequences

- One tool call fewer per chat turn with the operator, and no second notify for a question.
- With `notifyOnDone` on, the operator now gets a push for every operator turn that ends without its own report. That turn used to be silent unless `notifyOnIdle` was on. It is the answer to their own message, so this is intended. Turning off `notifyOnDone` turns it off.
- A routed child's operator turn without a notify now wakes an armed manager. Before this, only an explicit `done` did.
- Pushes from older daemons and older prompts are unchanged. An agent that still notifies `done` on an operator turn pushes once, as before.
