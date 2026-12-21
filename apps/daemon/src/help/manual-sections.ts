import type { ManualSection } from './manual.ts';
import { manual } from './manual.ts';

// The manual's `##` sections (manual.ts), in order, for the `flux help` lookup (help-lookup.ts):
// the title is the heading, the body what follows it up to the next one. The text before the first
// heading is the file's preamble, not a topic. A section's keywords are the search words its body
// may not use, so a lookup still finds it by them.
const keywords: Record<string, string[]> = {
  Overview: ['about', 'what', 'intro', 'flux', 'summary'],
  Roles: ['tier', 'tiers', 'manager', 'fleet', 'orchestrate', 'supervise', 'subagent', 'sub-agent'],
  'Agent tools': ['tool', 'tools', 'mcp', 'help'],
  Reporting: ['report', 'status', 'needs', 'blocked', 'done', 'question'],
  Wakes: ['wake', 'wakes', 'idle', 'woken', 'nudge'],
  'Talking to the operator': ['ask', 'question', 'questions', 'decision', 'push', 'phone', 'ring'],
  'Sending orders': ['send', 'order', 'broadcast', 'relay', 'children'],
  'Reusing a Builder': ['reuse', 'fresh', 'revive', 'clear', 'unarchive'],
  'Reading the tree': ['read', 'tree', 'children', 'log', 'transcript'],
  'Opening and archiving': ['open', 'spawn', 'new', 'archive', 'cap', 'limit'],
  'Pull requests and CI': ['pr', 'pull', 'request', 'github', 'ci', 'checks', 'review', 'merge'],
  Compaction: ['compact', 'compaction', 'context', 'token', 'shrink', 'window'],
  'Shared files': ['download', 'file', 'files', 'share', 'save', 'deliverable', 'export'],
  'Messages from local scripts': ['script', 'scripts', 'cron', 'hook', 'monitor', 'alert', 'cli'],
  'Pairing a device': ['pair', 'connect', 'qr', 'device', 'scan', 'link', 'setup', 'unpair'],
  Sessions: ['session', 'create', 'archive', 'restart', 'worktree', 'branch', 'tab', 'shortcut'],
  Harnesses: ['harness', 'claude', 'pi', 'opencode', 'runtime', 'backend'],
  Agents: ['agent', 'agents', 'model', 'effort', 'role', 'preset', 'read-only', 'readonly'],
  Skills: ['skill', 'skills', 'slash', 'command', 'template'],
  Settings: ['settings', 'config', 'configuration', 'repos', 'notifications', 'devices'],
  Updating: ['update', 'upgrade', 'self-update', 'version', 'release'],
  Troubleshooting: ['troubleshoot', 'trouble', 'error', 'problem', 'stuck', 'reconnect'],
  'Changes in 2.0': ['removed', 'renamed', 'old', 'v2', 'migration', 'flux_help', 'flux_notify'],
};

const sections = (markdown: string): ManualSection[] =>
  markdown
    .split(/^## /mu)
    .slice(1)
    .map((chunk) => {
      const end = chunk.indexOf('\n');
      const title = chunk.slice(0, end).trim();
      return { title, keywords: keywords[title] ?? [], body: chunk.slice(end + 1).trim() };
    });

export const manualSections: ManualSection[] = sections(manual);
