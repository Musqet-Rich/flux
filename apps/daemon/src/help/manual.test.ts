import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { managerTools } from '../manager-tools.ts';
import { prTools } from '../pr-tools.ts';
import { tierTools } from '../tier-tools.ts';
import { manual } from './manual.ts';
import { manualSections } from './manual-sections.ts';
import { manualFile } from './manual-file.ts';

// ADR 0063 § 10.1: one manual for agents and people, rewritten for v2.0.0.

const removed = [
  'flux_help',
  'flux_ask',
  'flux_notify',
  'flux_compact',
  'flux_file_send',
  'flux_pr_wait',
  'flux_pr_status',
  'flux_session_wait',
  'flux_session_answer',
  'flux_session_open',
  'flux_session_send',
  'flux_session_broadcast',
  'flux_session_close',
  'flux_session_rename',
  'flux_session_read',
  'flux_sessions_list',
  'flux_events_read',
];
const changes = 'Changes in 2.0';

const section = (title: string): string =>
  String(manualSections.find((entry) => entry.title === title)?.body);
const outside = manualSections.filter((entry) => entry.title !== changes);

test.each(outside.map((entry) => [entry.title, entry.body]))(
  'the "%s" section names no removed tool',
  (_title, body) => {
    expect(removed.filter((name) => body.includes(name))).toEqual([]);
  },
);

test('only the "Changes in 2.0" section names the removed tools, every one of them', () => {
  expect(outside).toHaveLength(manualSections.length - 1);
  expect(removed.filter((name) => !section(changes).includes(name))).toEqual([]);
});

test('the manual names every tool an agent can have, and documents flux_send in full', () => {
  const tools = [
    ...managerTools.tools.map((t) => t.name),
    ...prTools.names,
    ...tierTools.listed(true).map((t) => t.name),
    ...tierTools.listed(false).map((t) => t.name),
  ];
  expect(tools.filter((name) => !manual.includes(`\`${name}`))).toEqual([]);
  const send = section('Sending orders');
  expect(send).toContain('`"children"`');
  expect(send).toContain('Broadcast from <sender> to N sessions: act on it, do not relay it.');
  expect(send).toContain('**Do not relay a broadcast.**');
  const reuse = section('Reusing a Builder');
  expect(reuse).toContain('**Plain send.**');
  expect(reuse).toContain('**Fresh send.**');
});

test('the sections are the `##` headings in order, each with a body', () => {
  const headings = [...manual.matchAll(/^## (.+)$/gmu)].map((m) => m[1]);
  expect(manualSections.map((entry) => entry.title)).toEqual(headings);
  expect(manualSections.filter((entry) => entry.body === '')).toEqual([]);
  expect(manualSections[0]?.title).toBe('Overview');
});

test('the daemon writes the manual to its data dir, replacing an older one, with no temp left', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'flux-manual-'));
  manualFile.write(dir);
  manualFile.write(dir);
  expect(manualFile.path(dir)).toBe(join(dir, 'manual.md'));
  const written = await readFile(manualFile.path(dir), 'utf8');
  expect(written).toBe(manualFile.text());
  // The manual, then the running version's "What's new", for an agent with no shell (ADR 0051).
  expect(written.startsWith(manual)).toBe(true);
  expect(written.slice(manual.length)).toMatch(/^\n## What's new\n\nThis is v/u);
  expect(await readdir(dir)).toEqual(['manual.md']);
  await rm(dir, { recursive: true, force: true });
});

test('a failed write is logged, not thrown', () => {
  expect(() => {
    manualFile.write('/nonexistent/flux-data-dir');
  }).not.toThrow();
});
