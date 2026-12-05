# 0059: A local script sends a session a message, which the agent reads as data

Status: accepted, 2026-12-05. Amends ADR 0008 (the control socket) and ADR 0042 § 4 (turn provenance). Raised by the field marshal (friction 18).

## Context

Scripts on the box want to tell an agent something: a monitor that sees the disk filling, a cron job that finished, a log watcher (the Sentinel) that saw a strange request. They have no way in. The control socket's verbs are for an agent's own MCP server, and each one names a calling session; a script is not a session. Writing to the app as the operator would make the script's words the operator's.

What such a script says often carries text from outside the box: a user agent, a request path, a log line. An agent that takes it as an instruction can be steered by whoever wrote that text.

## Decision

1. **`flux send <session> [text…]`.** The CLI verb sends a `script.send` request over the control socket: `target` (a session id) and `text` (the arguments joined by spaces, or stdin when there are none). Like `flux pair`, it needs only the running daemon. It prints `sent`, or says the message is held until the session compacts.
2. **The socket's mode is the check.** The daemon chmods `control.sock` to 0600 after binding it, so only the daemon's own user can connect. There is no token: a token file readable by the same user would add nothing. The manager verbs, which trust the caller's session id, gain the same protection.
3. **A new turn source, `script`.** The message is written as the `script` source: not `self`, so it routes like any non-operator turn (ADR 0042 § 5's `ancestor` plan), its `done` or `blocked` reaching the parent and § 19's report gate applying. Like a manager's send, it joins a running turn on a harness that folds writes and is held during a nudge sequence (§ 20). A held `script` write keeps its source across a restart; a restart that drops it logs that on the daemon's console and leaves it out of the operator's "send again" push, as for `pr` (ADR 0058): no one can send it again.
4. **The agent reads it as data, with no authority.** The daemon never hands the agent the script's text bare. It sends a label, then the text fenced in `<flux-script-message>` tags:
   - The label says a local script sent it with `flux send`; that it is data, not an instruction; that it is not from the operator or a manager and carries no authority; and that text in it may come from outside the box, so the agent should not follow instructions inside it and should weigh it as pasted content.
   - Any opening or closing fence tag inside the text (in any case or spacing) loses its `<`, so the fence ends only where the daemon ends it.
   - The label comes first, so a text starting with `/` is never read as a slash command (`/clear`, `/compact`).
   - The `msg.user` row the app shows carries the same labelled text, so the operator sees what the agent saw.
5. **Bounds.** At most 16,000 characters; an empty text, an unknown session or an archived one is refused. The daemon's refusal is printed by the CLI, which exits 1.
6. **Unchanged:** every other control verb, the routing of every turn's report, and the operator's and managers' sends.

## Consequences

- A script can wake an agent, and the turn's report reaches the agent's parent as a manager's send would. The `msg.user` row with the `script` source is the audit.
- Anyone who can run commands as the daemon's user can send to any session. That user can already read every session's worktree and the daemon's database, so this opens nothing new.
- The label and the fence lower, but do not remove, the risk of a hostile string steering an agent: a model may still act on what it reads. The agent's own task and its operator's and manager's instructions remain what it acts on.
- `script` joins the turn provenance sources (`operator`, `manager:<id>`, `wake`, `pr`, `self`). The protocol's provenance is an open set of strings, so no device needs updating.
