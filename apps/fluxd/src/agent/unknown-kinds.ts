// Logs each kind of message fluxd does not know once, by its name only. The name comes from the
// process as well, so it is cut to what a name can be, and only so many are remembered.
export const unknownKinds = (log: (text: string) => void): ((kind: unknown) => void) => {
  const seen = new Set<string>();
  return (kind) => {
    const name = String(kind)
      .replaceAll(/[^\w:-]/gu, '')
      .slice(0, 60);
    if (seen.has(name) || seen.size >= 100) return;
    seen.add(name);
    log(`a message of a kind not known: ${name}`);
  };
};
