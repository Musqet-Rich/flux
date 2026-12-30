// In characters. The whole answer is well below what Claude takes from a tool: it gets 45,000 whole, and
// 60,000 not. `chat`: how much of it the recent chat of one session may be. `message`: of a longer one
// its beginning and its end are shown. As long is a report at most (6-director, 2).
export const readLimits = { answer: 40_000, chat: 12_000, message: 4000 };
