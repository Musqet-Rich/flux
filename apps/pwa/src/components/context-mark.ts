// The mark a session's context size earns (ADR 0042 § 20): amber above the box's high threshold,
// red above its red one, nothing below. The box judges the level (`contextLevel`, a loose
// string) and the device only draws it, so a level this build does not know draws nothing, and
// so does a daemon from before the field, which sends none. The size, when the box has one,
// rides along as `312k`.

export interface ContextMark {
  level: 'high' | 'red';
  text: string;
  label: string;
}

const kilo = (tokens: number): string =>
  tokens >= 1000 ? `${String(Math.round(tokens / 1000))}k` : String(tokens);

export const contextMark = (
  tokens: number | undefined,
  level: string | undefined,
): ContextMark | null => {
  if (level !== 'high' && level !== 'red') return null;
  const colour = level === 'red' ? 'red' : 'amber';
  if (tokens === undefined) return { level, text: '', label: `Context ${colour}` };
  const text = kilo(tokens);
  return { level, text, label: `Context ${text} tokens, ${colour}` };
};
