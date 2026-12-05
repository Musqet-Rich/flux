import type { RateWindow } from '@flux/protocol';
import { guards } from '@flux/protocol';

import type { EventInput } from '../create-event-log.ts';
import type { Mapped } from '../create-session-supervisor.ts';
import { claudeCost } from './claude-cost.ts';
import type { ClaudeLine } from './parse-stream-line.ts';
import { toolSummary } from './tool-summary.ts';

// Pure mapping from a parsed Claude line to Flux events (the table in architecture.md § Adapter).
// Session lifecycle (created, idle after result) is the supervisor's business; this only
// translates what the agent said. The supervisor keeps `Pending` across lines so tool.end can
// name the tool and know whether it wrote files. A line with a `parent` (a subagent's) maps to
// the same events with that `parent` on each; its ephemerals are dropped, since the delta
// buffer, the thinking indicator and the context reading all describe the main agent.

export interface Pending {
  tools: Map<string, string>;
  // Index of the thinking block being streamed, so its content_block_stop ends the indicator
  // while every other block's stop stays raw.
  thinking: number | null;
  // `subagent_type` by Agent call id, for a task_started line that does not name it itself.
  agents: Map<string, string>;
  // The `compact_result` from a compaction's status line, kept until its `compact_boundary`
  // arrives so the one event carries both the token delta and the outcome. Keyed by agent (the
  // main agent is `''`, a subagent its parent call), so a subagent's status never names the
  // main agent's result; cleared at each main-agent `result`, so a boundary with no status in
  // its own turn counts as successful (ADR 0042 § 20).
  compactResults?: Map<string, string>;
  // The running total the last `result` reported (claude-cost.ts), the base the next turn's cost
  // is a step from when its `result` does not say what it cost alone. Kept across processes, as
  // the total carries on across a `--resume`.
  costTotal?: number;
}

// Hook stderr is for the timeline, not an archive (protocol.md § 5).
const maxStderrBytes = 2 * 1024;

const maxOutputBytes = 64 * 1024;

const { isRecord, isString } = guards;

// The cap is 64 KiB of UTF-8 (protocol.md § 5), so it is measured in bytes, not characters.
const capOutput = (content: unknown): unknown => {
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  if (text === undefined) return content;
  const bytes = Buffer.byteLength(text);
  if (bytes <= maxOutputBytes) return content;
  const head = Buffer.from(text).subarray(0, maxOutputBytes).toString();
  return `${head}\n[truncated ${bytes - maxOutputBytes} bytes]`;
};

const rateWindows = (windows: Record<string, { utilization: number; resetsAt: number }>) =>
  Object.entries(windows).map(([name, w]): RateWindow => ({
    name,
    utilisation: Math.min(1, Math.max(0, w.utilization)),
    resetsAt: new Date(w.resetsAt * 1000).toISOString(),
  }));

const assistant = (
  line: ClaudeLine & { kind: 'assistant' },
  pending: Pending,
  cwd: string,
): Mapped => {
  const events: EventInput[] = [];
  for (const block of line.blocks) {
    if (block.type === 'text') {
      if (block.text !== '') events.push({ type: 'msg.assistant', payload: { text: block.text } });
    } else {
      pending.tools.set(block.id, block.name);
      const agentType = isRecord(block.input) ? block.input['subagent_type'] : undefined;
      if (block.name === 'Agent' && isString(agentType)) pending.agents.set(block.id, agentType);
      events.push({
        type: 'tool.start',
        payload: {
          toolId: block.id,
          name: block.name,
          input: block.input,
          summary: toolSummary.start(block.name, block.input, cwd),
        },
      });
    }
  }
  return { events };
};

const toolResult = (line: ClaudeLine & { kind: 'tool_result' }, pending: Pending): Mapped => {
  const events: EventInput[] = [];
  let filesChanged = false;
  for (const block of line.blocks) {
    const name = pending.tools.get(block.tool_use_id) ?? 'unknown';
    pending.tools.delete(block.tool_use_id);
    const ok = block.is_error !== true;
    if (ok && toolSummary.writes(name)) filesChanged = true;
    events.push({
      type: 'tool.end',
      payload: {
        toolId: block.tool_use_id,
        ok,
        summary: toolSummary.end(name, ok, line.toolUseResult, block.content),
        output: capOutput(block.content),
      },
    });
  }
  return { events, filesChanged };
};

// The main agent's running total and what the turn cost (protocol.md § 5 `turn.ended`): the
// result's own figure where it gives one, else its step from the total the last result named.
// With no last total in hand (the daemon restarted under a resumed agent) the step is unknown and
// no cost is given; the session's cost is folded from the totals (session-cost.ts) either way. A
// subagent's result, should one come, is inside the main agent's total and names none of it.
const turnCost = (line: ClaudeLine & { kind: 'result' }, pending: Pending) => {
  const { totalCostUsd, sinceLastUsd } = line;
  if (totalCostUsd === undefined || line.parent !== undefined) return {};
  const before = pending.costTotal;
  pending.costTotal = totalCostUsd;
  if (sinceLastUsd !== undefined) return { costUsd: sinceLastUsd, totalCostUsd };
  if (before === undefined) return { totalCostUsd };
  return { costUsd: claudeCost.step(before, totalCostUsd), totalCostUsd };
};

const result = (line: ClaudeLine & { kind: 'result' }, pending: Pending): Mapped => {
  if (line.parent === undefined) pending.compactResults?.clear();
  const mapped = turnEnded(line, turnCost(line, pending));
  return line.isError ? { ...mapped, turnError: true } : mapped;
};

const turnEnded = (
  line: ClaudeLine & { kind: 'result' },
  cost: { costUsd?: number; totalCostUsd?: number },
): Mapped => ({
  turnEnded: true,
  events: [
    {
      type: 'turn.ended',
      payload: {
        ...cost,
        ...(line.durationMs === undefined ? {} : { durationMs: line.durationMs }),
        ...(line.numTurns === undefined ? {} : { numTurns: line.numTurns }),
        ...(line.stopReason === undefined ? {} : { stopReason: line.stopReason }),
        ...(line.isError ? { error: true } : {}),
        ...(line.usage === undefined
          ? {}
          : {
              usage: {
                input: line.usage.input_tokens,
                output: line.usage.output_tokens,
                cacheRead: line.usage.cache_read_input_tokens,
                cacheWrite: line.usage.cache_creation_input_tokens,
              },
            }),
      },
    },
  ],
});

const raw = (data: unknown): Mapped => ({
  events: [{ type: 'raw', payload: { agent: 'claude', data } }],
});

const truncateStderr = (stderr: string): string => {
  if (Buffer.byteLength(stderr) <= maxStderrBytes) return stderr;
  return `${Buffer.from(stderr).subarray(0, maxStderrBytes).toString()}\n[truncated]`;
};

// The signals a session logs as events of their own (protocol.md § 5); null for the rest.
const signal = (line: ClaudeLine, pending: Pending): Mapped | null => {
  if (line.kind === 'task_started') {
    const { taskId, toolUseId, description, background } = line;
    const agentType = line.agentType ?? pending.agents.get(toolUseId);
    pending.agents.delete(toolUseId);
    const payload = {
      taskId,
      toolUseId,
      description,
      background,
      ...(agentType === undefined ? {} : { agentType }),
    };
    return { events: [{ type: 'task.started', payload }] };
  }
  if (line.kind === 'task_progress') {
    const { taskId, description, tokens } = line;
    const payload = { taskId, description, ...(tokens === undefined ? {} : { tokens }) };
    return { events: [{ type: 'task.progress', payload }] };
  }
  if (line.kind === 'task_ended') {
    const { taskId, status, summary, tokens } = line;
    const payload = { taskId, status, summary, ...(tokens === undefined ? {} : { tokens }) };
    return { events: [{ type: 'task.ended', payload }] };
  }
  if (line.kind === 'pr_published') {
    const { provider, url, repo, identifier, action } = line;
    const payload = { provider, url, repo, identifier, action };
    return { events: [{ type: 'pr.published', payload }] };
  }
  if (line.kind === 'hook_failed') {
    const { hookName, hookEvent, exitCode, stderr } = line;
    const payload = {
      hookName,
      hookEvent,
      ...(exitCode === undefined ? {} : { exitCode }),
      stderr: truncateStderr(stderr),
    };
    return { events: [{ type: 'hook.failed', payload }] };
  }
  if (line.kind === 'vcs_changed') return { events: [], vcsChanged: line.vcsKind };
  return null;
};

// Claude's compaction is two lines: a status line carrying `compact_result` (kept on `pending`)
// and the `compact_boundary` with the token delta, which emits the one event with the result the
// status line named (defaulting to success when no such line was seen).
// A successful main-agent boundary is also the session's compaction (`compacted`); a subagent's
// is its own, and `underParent` drops the signal.
const compact = (line: ClaudeLine, pending: Pending): Mapped | null => {
  const agent = line.parent ?? '';
  if (line.kind === 'compact_status') {
    pending.compactResults ??= new Map();
    pending.compactResults.set(agent, line.result);
    return { events: [], compacting: true };
  }
  if (line.kind !== 'compact_boundary') return null;
  const { trigger, preTokens, postTokens, durationMs } = line;
  const outcome = pending.compactResults?.get(agent) ?? 'success';
  pending.compactResults?.delete(agent);
  const payload = { trigger, preTokens, postTokens, durationMs, result: outcome };
  const events: EventInput[] = [{ type: 'compact.boundary', payload }];
  return outcome === 'failure' ? { events } : { events, compacted: { postTokens } };
};

// Thinking is ephemeral: on at the block's start, a token count on each report, off at the
// block's stop. A count outside a thinking block would leave the indicator stuck, so it stays raw.
const thinking = (line: ClaudeLine, pending: Pending): Mapped | null => {
  if (line.kind === 'thinking_start') {
    pending.thinking = line.index;
    return { events: [], thinking: { active: true } };
  }
  if (line.kind === 'thinking_tokens') {
    if (pending.thinking === null) return raw(line);
    return { events: [], thinking: { active: true, estimatedTokens: line.estimatedTokens } };
  }
  if (line.kind === 'block_stop') {
    if (line.index !== pending.thinking) return raw(line.data);
    pending.thinking = null;
    return { events: [], thinking: { active: false } };
  }
  return null;
};

// An if-chain rather than a switch: the lint set wants a default branch and an exhaustive
// switch at once, and a chain satisfies both with the `other` case as the final return.
const mapBody = (line: ClaudeLine, pending: Pending, cwd: string): Mapped => {
  // `init` names the model as configured (`haiku`), once per prompt; `message_start` names the
  // one each call actually ran (`claude-haiku-4-5-20251001`, and a `/model` mid-session shows
  // there). Only the latter is the running spec: the two differ for any dated model, and the
  // transcript's effort belongs to the resolved id.
  if (line.kind === 'init') {
    return { events: [], agentSessionId: line.sessionId, turnStart: true };
  }
  if (line.kind === 'user_text') {
    return { events: [{ type: 'msg.user', payload: { text: line.text } }] };
  }
  // A `compacting` status opens a `/compact` turn (or Claude's own compaction): the nudge
  // sequence tells its compact turn from one the harness started by it (ADR 0042 § 20).
  if (line.kind === 'status') {
    return line.status === 'compacting'
      ? { events: [], compacting: true }
      : { events: [], running: line.status === 'requesting' };
  }
  if (line.kind === 'delta') return { events: [], delta: line.text };
  if (line.kind === 'assistant') return assistant(line, pending, cwd);
  // The level itself is the adapter's to act on (claude-adapter.ts); the timeline shows the reply.
  if (line.kind === 'effort_set') {
    return { events: [{ type: 'msg.assistant', payload: { text: line.text } }] };
  }
  if (line.kind === 'tool_result') return toolResult(line, pending);
  // Logged already as the write's `msg.user`; the binder takes it (supervisor-turns.ts).
  if (line.kind === 'echo') return { events: [], echoed: line.text };
  if (line.kind === 'result') return result(line, pending);
  if (line.kind === 'rate_limit') {
    return { events: [{ type: 'rate_limit', payload: { windows: rateWindows(line.windows) } }] };
  }
  // The window is the adapter's to resolve (context-window.ts); the mapper only reports the size.
  if (line.kind === 'context') {
    // A line that names no model (the parser's `''`) says nothing about the spec.
    const spec = line.model === '' ? {} : { spec: { model: line.model } };
    return { events: [], context: { tokens: line.tokens, model: line.model }, ...spec };
  }
  const mapped = thinking(line, pending) ?? signal(line, pending) ?? compact(line, pending);
  if (mapped !== null) return mapped;
  const data = line.kind === 'other' ? line.data : line;
  // A hook starting (logged raw as before) shows a turn on its way (ADR 0042 § 20).
  const hook = isRecord(data) && data['subtype'] === 'hook_started';
  return hook ? { ...raw(data), hookStarted: true } : raw(data);
};

const underParent = (mapped: Mapped, parent: string): Mapped => {
  const { events, filesChanged } = mapped;
  for (const event of events) event.parent = parent;
  return { events, ...(filesChanged === undefined ? {} : { filesChanged }) };
};

export const mapClaudeLine = (line: ClaudeLine, pending: Pending, cwd: string): Mapped => {
  const mapped = mapBody(line, pending, cwd);
  return line.parent === undefined ? mapped : underParent(mapped, line.parent);
};
