import type { SessionSummary } from '@flux/protocol';

// A session's context size, level and last compaction (ADR 0042 § 20), each only when known, so
// a plain manager sees a session growing before anyone pushes about it.
const contextOf = (
  s: SessionSummary,
): Pick<SessionSummary, 'contextTokens' | 'contextLevel' | 'compactedAt'> => ({
  ...(s.contextTokens === undefined ? {} : { contextTokens: s.contextTokens }),
  ...(s.contextLevel === undefined ? {} : { contextLevel: s.contextLevel }),
  ...(s.compactedAt === undefined ? {} : { compactedAt: s.compactedAt }),
});

const contextLine = (s: SessionSummary): string => {
  const parts = [
    ...(s.contextTokens === undefined ? [] : [`${String(s.contextTokens)} tokens`]),
    ...(s.contextLevel === undefined ? [] : [`level ${s.contextLevel}`]),
    ...(s.compactedAt === undefined ? [] : [`last compacted ${s.compactedAt}`]),
  ];
  return parts.length === 0 ? '' : `context: ${parts.join(', ')}\n`;
};

export const sessionContext: { of: typeof contextOf; line: typeof contextLine } = {
  of: contextOf,
  line: contextLine,
};
