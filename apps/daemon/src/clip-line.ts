// Flatten and cap a line, so a manager's digest stays small enough to supervise from and an audit
// detail stays one short line (ADR 0025).
export const clipLine = (text: string): string => {
  const flat = text.replaceAll('\n', ' ');
  return flat.length > 120 ? `${flat.slice(0, 117)}…` : flat;
};
