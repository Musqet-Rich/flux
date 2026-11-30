// The shapes a captured agent recording must not carry into this public repository, and the
// placeholders the scrubber (scrub-recording.ts) puts in their place. The guard test
// (fixture-privacy.test.ts) reads the same patterns, so what the scrubber removes and what the
// guard refuses cannot drift apart.

const placeholderHome = '/home/user';
const placeholderUser = 'user';
const placeholderEmail = 'redacted@example.com';
const placeholderSecret = '[redacted]'; // secrets-allow: the redaction placeholder
const placeholderWord = 'acme';

// A home directory, `/Users/<name>` or `/home/<name>`, and Claude Code's project-folder spelling
// of one, `-Users-<name>-code-...`. The name is group 1.
const homeSlashed = (): RegExp => /\/(?:Users|home)\/([\w.]+)/gu;
const homeDashed = (): RegExp => /(?<![A-Za-z0-9])-(?:Users|home)-([A-Za-z0-9_]+)/gu;

// A claude.ai connector as an MCP server entry (a whole JSON string, possibly inside escaped
// JSON) and as a tool name. Group 1 is the connector's name, or its slug and tool.
const connectorServer = (): RegExp => /"claude\.ai ([^"\\]+)\\?"/gu;
const connectorTool = (): RegExp => /mcp__claude_ai_([A-Za-z0-9]+(?:_[A-Za-z0-9]+)*)__([\w-]+)/gu;
const connectorPlaceholder = /^Connector\d+$/u;
const toolPlaceholder = /^tool\d+$/u;

const email = (): RegExp => /[\w.%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/gu;

// Credential shapes, each anchored so it does not fire inside an ordinary word. The last one is
// any long token-shaped value (no spaces or colons, so not a date or prose) under an auth-ish
// JSON key, possibly inside escaped JSON.
const tokenShapes = (): RegExp[] => [
  /(?<![A-Za-z0-9])sk-[\w-]{20,}/gu,
  /(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,})/gu,
  /(?<![A-Za-z0-9])xox[abprs]-[A-Za-z0-9-]{10,}/gu,
  /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}/gu,
  /(?<![A-Za-z0-9])eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]+/gu,
  /(?<![A-Za-z0-9])[Bb]earer [\w.~+/=-]{16,}/gu,
];
const authField = (): RegExp =>
  /(\\?"[\w-]*(?:token|secret|password|passwd|api_?key|authorization|credential|cookie)[\w-]*\\?"\s*:\s*\\?")([\w+/=.~-]{16,})(?=\\?")/giu;

export const recordingPatterns = {
  placeholderHome,
  placeholderUser,
  placeholderEmail,
  placeholderSecret,
  placeholderWord,
  homeSlashed,
  homeDashed,
  connectorServer,
  connectorTool,
  connectorPlaceholder,
  toolPlaceholder,
  email,
  tokenShapes,
  authField,
};
