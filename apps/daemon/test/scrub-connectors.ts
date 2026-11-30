import { recordingPatterns } from './recording-patterns.ts';

// Renames every claude.ai connector in a recording to `Connector<n>` and each of its tools to
// `tool<n>`, numbered in order of first appearance, so the same input always gives the same
// output and distinct tools stay distinct (tool counts do not change). The server entry
// `claude.ai Google Drive` and the tool prefix `mcp__claude_ai_Google_Drive__` name the same
// connector: the slug is the name with every other character turned into `_`.

const slugOf = (name: string): string => name.replaceAll(/[^A-Za-z0-9]/gu, '_');

interface Connector {
  placeholder: string;
  names: Set<string>;
  tools: Map<string, string>;
}

const numberOf = (slug: string): number => Number(slug.slice('Connector'.length));

// Finds the connectors and tools in order of first appearance and assigns their placeholders.
const assign = (text: string): Map<string, Connector> => {
  const connectors = new Map<string, Connector>();
  const { connectorServer, connectorTool, connectorPlaceholder } = recordingPatterns;
  const found = [
    ...[...text.matchAll(connectorServer())].map((m) => ({
      at: m.index,
      slug: slugOf(m[1] ?? ''),
      name: m[1] ?? '',
    })),
    ...[...text.matchAll(connectorTool())].map((m) => ({
      at: m.index,
      slug: m[1] ?? '',
      tool: m[2] ?? '',
    })),
  ].toSorted((a, b) => a.at - b.at);
  const taken = found.filter((f) => connectorPlaceholder.test(f.slug)).map((f) => numberOf(f.slug));
  let next = Math.max(0, ...taken) + 1;
  for (const f of found) {
    if (connectorPlaceholder.test(f.slug)) continue;
    let connector = connectors.get(f.slug);
    if (connector === undefined) {
      connector = { placeholder: `Connector${next}`, names: new Set(), tools: new Map() };
      next += 1;
      connectors.set(f.slug, connector);
    }
    if ('name' in f) connector.names.add(f.name);
    if ('tool' in f && !connector.tools.has(f.tool)) {
      connector.tools.set(f.tool, `tool${connector.tools.size + 1}`);
    }
  }
  return connectors;
};

// Every `claude.ai <Name>` is renamed, quoted or not (a status message can list them in prose),
// longest name first so `Slack` cannot eat the front of `Slack Enterprise`.
export const scrubConnectors = (text: string): string => {
  const connectors = assign(text);
  const names = [...connectors.values()]
    .flatMap((c) => [...c.names].map((name) => ({ name, placeholder: c.placeholder })))
    .toSorted((a, b) => b.name.length - a.name.length);
  let out = text;
  for (const { name, placeholder } of names) {
    out = out.replaceAll(`claude.ai ${name}`, `claude.ai ${placeholder}`);
  }
  return out.replaceAll(recordingPatterns.connectorTool(), (whole, slug: string, tool: string) => {
    const connector = connectors.get(slug);
    if (connector === undefined) return whole;
    return `mcp__claude_ai_${connector.placeholder}__${connector.tools.get(tool) ?? tool}`;
  });
};
