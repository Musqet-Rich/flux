import { expect, test } from 'vitest';

import type { RpcMethod } from './rpc-methods.ts';
import { rpcResults } from './rpc-results.ts';

const summary = {
  session: 's1',
  title: 'T',
  repo: '/r',
  branch: 'main',
  harness: 'claude',
  state: 'idle',
  lastSeq: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};
const usage = { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 };
const event = {
  seq: 1,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type: 'msg.user',
  payload: { text: 'hi' },
};
const content = { content: 'x', binary: false };
const device = { deviceId: 'd', pairedAt: '2026-01-01T00:00:00Z', current: true };
const settings = {
  flux: {
    reposDir: '/r',
    defaultHarness: 'claude',
    notifyOnAsk: true,
    notifyOnIdle: true,
    notifyOnDone: true,
  },
  env: { relayUrl: 'r', dataDir: 'd', daemonName: 'n', pushSubject: 'p', claudeCommand: 'c' },
  harnessConfig: { claudeMd: '', settingsJson: '{}' },
  agents: [{ name: 'reviewer', harness: 'claude', model: 'opus', role: 'be terse' }],
};

// One accepted and one rejected value per method; the table is the spec of protocol.md § 7.
const cases: { [M in RpcMethod]: [ok: unknown, bad: unknown] } = {
  hello: [
    {
      protocol: 1,
      daemon: 'd',
      sessions: [summary],
      vapidPublicKey: 'k',
      agents: ['claude', 'pi', 'opencode'],
      version: '1.2.3',
    },
    { protocol: 1 },
  ],
  'events.sync': [
    { events: [event], complete: true },
    { events: [{}], complete: true },
  ],
  'sessions.list': [[summary], [{ ...summary, state: 'busy' }]],
  'sessions.cost': [
    { costUsd: 0.1, usage, turns: 2 },
    { costUsd: 0.1, usage: {}, turns: 2 },
  ],
  'sessions.create': [summary, { ...summary, lastSeq: -1 }],
  'sessions.createHelp': [summary, { ...summary, harness: 'gpt' }],
  'sessions.archive': [{}, null],
  'sessions.unarchive': [{}, null],
  'sessions.clear': [{}, 'done'],
  'sessions.rename': [{}, 'x'],
  'sessions.setMeter': [{}, 'on'],
  'sessions.setPreview': [{}, null],
  'sessions.restart': [{}, 'ok'],
  'sessions.setChain': [{ adopted: ['a'], unassigned: [] }, { adopted: [] }],
  'sessions.setParent': [
    { adopted: [], unassigned: ['b'] },
    { adopted: [1], unassigned: [] },
  ],
  'sessions.release': [{}, null],
  'agent.send': [{ seq: 3 }, { seq: 0 }],
  'agent.interrupt': [{}, 1],
  'comments.add': [{ commentId: 'c' }, { commentId: 1 }],
  'comments.remove': [{}, undefined],
  'git.status': [{ files: [{ path: 'a', status: 'M' }] }, { files: [{ path: 'a', status: 'X' }] }],
  'git.diff': [{ diff: '' }, { diff: null }],
  'git.show': [content, { content: 'x' }],
  'git.log': [{ commits: [{ sha: 'a', subject: 's', author: 'me', ts: 't' }] }, { commits: [{}] }],
  'git.commit': [{ sha: 'abc' }, { sha: 1 }],
  'git.push': [{ remote: 'origin', branch: 'b' }, { remote: 'origin' }],
  'git.pr': [{ url: 'https://x/pull/1' }, {}],
  'fs.read': [
    { ...content, hash: 'ab', truncated: true },
    { content: 1, binary: false },
  ],
  'fs.write': [{ hash: 'ab' }, { hash: 1 }],
  'fs.list': [{ entries: [{ name: 'a', kind: 'dir' }] }, { entries: [{ name: 'a', kind: 'x' }] }],
  'repos.list': [
    { repos: [{ path: '/r', name: 'r', branches: ['main'] }] },
    { repos: [{ path: '/r' }] },
  ],
  'shared.list': [{ root: '/f', entries: [] }, { entries: [] }],
  'shared.recent': [{ root: '/f', files: [] }, { root: '/f' }],
  'shared.read': [{ ...content, size: 1, mime: 'text/plain' }, content],
  'pair.request': [{ deviceId: 'd' }, {}],
  'push.subscribe': [{}, false],
  'presence.set': [{}, false],
  'devices.list': [[device, { ...device, name: 'phone', lastSeenAt: 't' }], [{ deviceId: 'd' }]],
  'devices.remove': [{}, 0],
  'settings.get': [settings, { ...settings, harnessConfig: {} }],
  'settings.set': [settings, { flux: settings.flux }],
  'skills.list': [
    { skills: [{ name: 'review', body: '# Review\n' }] },
    { skills: [{ name: 'review' }] },
  ],
  'skills.write': [{}, 0],
  'skills.delete': [{}, null],
  'pwa.sample': [{}, 0],
  'attach.begin': [{ attachmentId: 'a' }, {}],
  'attach.chunk': [{}, null],
  'attach.end': [{ path: '/d/a', size: 3 }, { path: '/d/a' }],
  'attach.read': [
    { data: 'AA==', size: 1, mime: 'image/png', name: 'a.png' },
    { data: 'AA==', size: 1, mime: 'image/png' },
  ],
  'attach.delete': [{}, 0],
  'daemon.update': [{}, 0],
  'daemon.checkUpdate': [
    { current: '1.0.0', latest: null, available: false, verified: null },
    { current: 1, latest: null, available: false, verified: null },
  ],
  'shell.run': [{ runId: 'r1' }, {}],
  'shell.interrupt': [{}, 0],
  'spend.read': [
    { accounts: [], leads: [], unmanaged: [], since: { today: 'a', week: 'b' } },
    { accounts: [], leads: [], unmanaged: [] },
  ],
  'spend.setStopLine': [{}, null],
  'manual.read': [{ markdown: '# Flux' }, { markdown: 1 }],
  'process.list': [{ processes: [] }, { processes: [{ pid: 0 }] }],
  'process.stop': [{}, null],
};

test.each(Object.entries(cases))('%s result guard accepts and rejects', (method, [ok, bad]) => {
  const guard = rpcResults[method as RpcMethod];
  expect(guard(ok)).toBe(true);
  expect(guard(bad)).toBe(false);
});

// A page from a newer box may carry event types this build does not know (protocol.md § 8); the
// page must still be accepted or the session can never catch up.
test('events.sync accepts a page containing unknown event types', () => {
  const future = { ...event, seq: 2, type: 'msg.future', payload: { any: true } };
  expect(rpcResults['events.sync']({ events: [event, future], complete: true })).toBe(true);
});

test('optional fields may be present or absent, never wrong', () => {
  expect(rpcResults['git.show']({ ...content, hash: 1 })).toBe(false);
  expect(rpcResults['git.show']({ ...content, hash: null })).toBe(false);
  expect(rpcResults['fs.read']({ ...content, truncated: 'yes' })).toBe(false);
  expect(rpcResults['fs.read']({ ...content, truncated: 1 })).toBe(false);
  expect(rpcResults['fs.read']({ ...content, hash: 'ab' })).toBe(true);
  expect(rpcResults.hello({ protocol: 1, daemon: 'd', sessions: [] })).toBe(true);
  expect(rpcResults.hello({ protocol: 1, daemon: 'd', sessions: [], vapidPublicKey: 1 })).toBe(
    false,
  );
  expect(rpcResults.hello({ protocol: 1, daemon: 'd', sessions: [], agents: ['pi'] })).toBe(true);
  expect(rpcResults.hello({ protocol: 1, daemon: 'd', sessions: [], agents: ['gpt'] })).toBe(false);
  // An old daemon omits `version`; a current one sends the string; a non-string is refused.
  expect(rpcResults.hello({ protocol: 1, daemon: 'd', sessions: [], version: '1.0.0' })).toBe(true);
  expect(rpcResults.hello({ protocol: 1, daemon: 'd', sessions: [], version: 1 })).toBe(false);
  expect(rpcResults.hello({ protocol: 1, daemon: 'd', sessions: [], home: '/Users/user' })).toBe(
    true,
  );
  expect(rpcResults.hello({ protocol: 1, daemon: 'd', sessions: [], home: 1 })).toBe(false);
  expect(rpcResults.hello({ protocol: 1, daemon: 'd', sessions: [], context: true })).toBe(true);
  expect(rpcResults.hello({ protocol: 1, daemon: 'd', sessions: [], context: 1 })).toBe(false);
  expect(rpcResults['git.status']({ files: [{ path: 'b', status: 'R', from: 'a' }] })).toBe(true);
  expect(rpcResults['git.status']({ files: [{ path: 'b', status: 'R', from: 1 }] })).toBe(false);
  expect(rpcResults['devices.list']([{ ...device, name: 1 }])).toBe(false);
  expect(rpcResults['devices.list']([{ ...device, lastSeenAt: 1 }])).toBe(false);
  expect(rpcResults['devices.list']([{ ...device, current: 'yes' }])).toBe(false);
  const { createdAt, ...older } = summary;
  expect(createdAt).toBeTypeOf('string');
  expect(rpcResults['sessions.list']([older])).toBe(true);
  expect(rpcResults['sessions.list']([{ ...summary, createdAt: 1 }])).toBe(false);
  expect(rpcResults['sessions.list']([{ ...summary, worktree: '/w/s1', head: 'x' }])).toBe(true);
  expect(rpcResults['sessions.list']([{ ...summary, worktree: 1 }])).toBe(false);
  expect(rpcResults['sessions.list']([{ ...summary, head: 1 }])).toBe(false);
  expect(rpcResults['sessions.list']([{ ...summary, archived: true, worktreeExists: false }])).toBe(
    true,
  );
  expect(rpcResults['sessions.list']([{ ...summary, archived: 'yes' }])).toBe(false);
  expect(rpcResults['sessions.list']([{ ...summary, worktreeExists: 0 }])).toBe(false);
  expect(rpcResults['sessions.list']([{ ...summary, model: 'opus', effort: 'high' }])).toBe(true);
  expect(rpcResults['sessions.list']([{ ...summary, model: 1 }])).toBe(false);
  expect(rpcResults['sessions.list']([{ ...summary, effort: 1 }])).toBe(false);
  // Context: an unknown level is still a string, so a later value never fails this guard.
  const context = { contextTokens: 160_000, contextLevel: 'later', compactedAt: 'ts' };
  expect(rpcResults['sessions.list']([{ ...summary, ...context }])).toBe(true);
  expect(rpcResults['sessions.list']([{ ...summary, contextTokens: 1.5 }])).toBe(false);
  expect(rpcResults['sessions.list']([{ ...summary, contextLevel: 1 }])).toBe(false);
  expect(rpcResults['sessions.list']([{ ...summary, compactedAt: 1 }])).toBe(false);
});

// The manager tree (ADR 0042 § 1): optional, each of its own type.
test('sessions.list accepts the tree fields and rejects the wrong types', () => {
  const tree = { parent: 's0', chain: true, down: false };
  expect(rpcResults['sessions.list']([{ ...summary, ...tree }])).toBe(true);
  expect(rpcResults['sessions.list']([{ ...summary, parent: 1 }])).toBe(false);
  expect(rpcResults['sessions.list']([{ ...summary, chain: 'yes' }])).toBe(false);
  expect(rpcResults['sessions.list']([{ ...summary, down: 1 }])).toBe(false);
});

test('sessions.list accepts the meter flag and rejects the wrong type', () => {
  expect(rpcResults['sessions.list']([{ ...summary, meter: true }])).toBe(true);
  expect(rpcResults['sessions.list']([{ ...summary, meter: 'on' }])).toBe(false);
});

// checkUpdate's nullable and non-empty-when-present fields (protocol.md § 7): a string or null
// `latest`/`verified`, an absent or non-empty `reason`, and the negative of each.
test('daemon.checkUpdate accepts its nullable shape and rejects the wrong one', () => {
  const check = rpcResults['daemon.checkUpdate'];
  expect(check({ current: '1.0.0', latest: '1.2.0', available: true, verified: true })).toBe(true);
  expect(
    check({
      current: '1.0.0',
      latest: '1.2.0',
      available: false,
      verified: false,
      reason: 'bad_hash',
    }),
  ).toBe(true);
  expect(check({ current: '1.0.0', latest: null, available: false, verified: null })).toBe(true);
  expect(check({ current: '1.0.0', latest: 1, available: false, verified: null })).toBe(false);
  expect(check({ current: '1.0.0', latest: null, available: 'no', verified: null })).toBe(false);
  expect(check({ current: '1.0.0', latest: null, available: false, verified: 'x' })).toBe(false);
  expect(
    check({ current: '1.0.0', latest: null, available: false, verified: null, reason: '' }),
  ).toBe(false);
  expect(
    check({ current: '1.0.0', latest: null, available: false, verified: null, reason: 1 }),
  ).toBe(false);
});

test('sessions.list accepts a Preview URL and rejects the wrong type', () => {
  const url = 'https://box.tail1234.ts.net:5173';
  expect(rpcResults['sessions.list']([{ ...summary, previewUrl: url }])).toBe(true);
  expect(rpcResults['sessions.list']([{ ...summary, previewUrl: null }])).toBe(false);
});
