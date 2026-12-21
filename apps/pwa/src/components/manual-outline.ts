// The Help page's cut of the manual (ADR 0063 § 10): its `# ` title, the text before the first
// `## ` heading, then one part per `## ` heading, which is what the index lists. A heading inside
// a fenced code block is code, not a heading. Each part's `id` is a slug of its title, made
// unique, for the element the index scrolls to; the URL fragment is the pairing link's
// (protocol.md § 1), so the index scrolls rather than linking to `#id`.

export interface ManualPart {
  id: string;
  title: string;
  body: string;
}

export interface ManualOutline {
  title: string | null;
  intro: string;
  parts: ManualPart[];
}

const fence = /^\s{0,3}(`{3,}|~{3,})/u;

const slug = (title: string): string =>
  title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .replaceAll(/^-|-$/gu, '');

const outline = (markdown: string): ManualOutline => {
  const result: ManualOutline = { title: null, intro: '', parts: [] };
  const taken = new Set<string>();
  const idFor = (title: string): string => {
    const base = `help-${slug(title) || 'section'}`;
    let id = base;
    for (let n = 2; taken.has(id); n += 1) id = `${base}-${String(n)}`;
    taken.add(id);
    return id;
  };
  let open: string | null = null;
  let lines: string[] = [];
  let current: { id: string; title: string } | null = null;
  const flush = (): void => {
    const body = lines.join('\n').trim();
    if (current === null) result.intro = body;
    else result.parts.push({ ...current, body });
    lines = [];
  };
  for (const line of markdown.split('\n')) {
    const marker = fence.exec(line)?.[1];
    if (marker !== undefined) {
      if (open === null) open = marker[0] ?? null;
      else if (marker[0] === open) open = null;
    }
    const heading =
      open === null && marker === undefined ? /^(#{1,2}) +(.+?)\s*#*\s*$/u.exec(line) : null;
    if (
      heading?.[1] === '#' &&
      result.title === null &&
      current === null &&
      lines.every((l) => l.trim() === '')
    ) {
      result.title = heading[2] ?? null;
      continue;
    }
    if (heading?.[1] === '##') {
      flush();
      const title = heading[2] ?? '';
      current = { id: idFor(title), title };
      continue;
    }
    lines.push(line);
  }
  flush();
  return result;
};

export const manualOutline: { outline: typeof outline } = { outline };
