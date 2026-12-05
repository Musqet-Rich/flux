// The close grace for a child that leaves on stdin EOF (#223). Generous, so a loaded box never
// outruns it and turns a clean exit into a kill; finite and well under the daemon test timeout,
// so a child that stops leaving on EOF is escalated, reaped and fails its assertion rather than
// hanging the test and leaving the process behind.
export const exitGrace = { graceMs: 8000 };
