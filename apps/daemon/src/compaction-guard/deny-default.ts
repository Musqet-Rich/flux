// Tokens of context above which the compaction guard denies every tool call at once (ADR 0063 §
// 6.5), when the operator has not set them: 200k, or red when amber is already at or above 200k
// (a box set up before the guard, on a wide window), so the default always sits above amber and
// an install that never stored the mark is not refused its next settings save.
const mark = 200_000;

export const denyDefault = (high: number, red: number): number => (mark > high ? mark : red);
