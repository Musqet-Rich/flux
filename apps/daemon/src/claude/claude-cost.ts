// Claude Code reports cost on each `result` as `total_cost_usd`, the agent session's running
// total: it grows across the turns of one process and carries on across a `--resume` (the 2.1.337
// binary restores it from the transcript; no fixture captures a resume), while a fresh session (a
// clear, or no session to resume) starts again from zero. A turn's own cost is therefore a step in
// that total (fixture session-two-turns: 0.3327, then 0.3962 for a second turn that cost 0.0635;
// effort-set: a slash command adds nothing).

export const claudeCost = {
  // What a turn cost given the total before it and the one it ended on: the step, or the whole
  // total when it fell, since a running total only falls when a new one starts. A new total that
  // has already passed the old one by its first turn is read as a step, the one case this misses.
  step: (before: number, total: number): number => (total >= before ? total - before : total),
};
