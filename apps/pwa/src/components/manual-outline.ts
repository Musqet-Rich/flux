// The Help page's cut of the manual (ADR 0063 § 10): its `# ` title, the text before the first
// `## ` heading, then one part per `## ` heading, which is what the index lists. A heading inside
// a fenced code block is code, not a heading, the fence being what the renderer takes for one
// (tokenise-markdown.ts: three backticks). Each part's `id` is a slug of its title under its own
// `manual-` prefix, made unique, for the element the index scrolls to; the URL fragment is the pairing link's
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

const fence = /^\s{0,3}```\s*[\w+#.-]*\s*$/u;
// A closing run of `#` needs a space before it, so `## Using C#` keeps its `#`.
const headingRe = /^(#{1,2}) +(.+?)(?:\s+#+)?\s*$/u;

const slug = (title: string): string =>
  title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .replaceAll(/^-|-$/gu, '');

const outline = (markdown: string): ManualOutline => {
  const result: ManualOutline = { title: null, intro: '', parts: [] };
  const taken = new Set<string>();
  const idFor = (title: string): string => {
    const base = `manual-${slug(title) || 'section'}`;
    let id = base;
    for (let n = 2; taken.has(id); n += 1) id = `${base}-${String(n)}`;
    taken.add(id);
    return id;
  };
  let inFence = false;
  let lines: string[] = [];
  let current: { id: string; title: string } | null = null;
  const flush = (): void => {
    const body = lines.join('\n').trim();
    if (current === null) result.intro = body;
    else result.parts.push({ ...current, body });
    lines = [];
  };
  for (const line of markdown.split('\n')) {
    const isFence = fence.test(line);
    if (isFence) inFence = !inFence;
    const heading = inFence || isFence ? null : headingRe.exec(line);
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
      // Shown as plain text in the index and the section's heading, so a code span's ticks go.
      const title = (heading[2] ?? '').replaceAll('`', '');
      current = { id: idFor(title), title };
      continue;
    }
    lines.push(line);
  }
  flush();
  return result;
};

export const manualOutline: { outline: typeof outline } = { outline };
