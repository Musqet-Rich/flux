import { expect, test } from 'vitest';

import { settings } from './settings.ts';

const flux = {
  reposDir: '/home/flux/repos',
  defaultHarness: 'claude',
  notifyOnAsk: true,
  notifyOnIdle: true,
  notifyOnDone: false,
};
const env = {
  relayUrl: 'https://flux.example',
  dataDir: '/home/flux/.flux',
  daemonName: 'flux@box',
  pushSubject: 'mailto:ops@example.com',
  claudeCommand: 'claude',
};
const harnessConfig = { claudeMd: '# rules', settingsJson: '{}' };
const agents = [
  { name: 'reviewer', harness: 'claude', model: 'opus', effort: 'high', role: 'be terse' },
];

test.each([
  [{ flux, env, harnessConfig, agents }, true],
  [{ flux, env, harnessConfig, agents: [] }, true],
  [{ flux, env, harnessConfig, agents: [{ name: 'bare' }] }, true],
  [{ flux: { ...flux, defaultHarness: 'pi' }, env, harnessConfig, agents }, true],
  [{ flux: { ...flux, defaultHarness: 'opencode' }, env, harnessConfig, agents }, true],
  [{ flux: { ...flux, defaultHarness: 'gpt' }, env, harnessConfig, agents }, false],
  [{ flux: { ...flux, notifyOnDone: 'no' }, env, harnessConfig, agents }, false],
  [{ flux: { ...flux, reposDir: 1 }, env, harnessConfig, agents }, false],
  // The context thresholds are optional, so a daemon from before them still passes.
  [
    {
      flux: { ...flux, contextHighTokens: 150_000, contextRedTokens: 300_000 },
      env,
      harnessConfig,
    },
    true,
  ],
  [{ flux: { ...flux, contextHighTokens: 0 }, env, harnessConfig }, false],
  [{ flux: { ...flux, contextRedTokens: '300k' }, env, harnessConfig }, false],
  [{ flux: { ...flux, contextDenyTokens: 200_000 }, env, harnessConfig }, true],
  [{ flux: { ...flux, contextDenyTokens: '200k' }, env, harnessConfig }, false],
  // `askTool` is optional, so a daemon from before it still passes.
  [{ flux: { ...flux, askTool: false }, env, harnessConfig }, true],
  [{ flux: { ...flux, askTool: 'off' }, env, harnessConfig }, false],
  [{ flux: { ...flux, sharedFolder: '/srv/files' }, env, harnessConfig }, true],
  [{ flux: { ...flux, sharedFolder: 1 }, env, harnessConfig }, false],
  [{ flux: { ...flux, quietHours: null, activeWindowMinutes: 10 }, env, harnessConfig }, true],
  [{ flux: { ...flux, activeWindowMinutes: -1 }, env, harnessConfig }, false],
  [{ flux, env: { ...env, claudeCommand: undefined }, harnessConfig, agents }, false],
  [{ flux, env, harnessConfig: { claudeMd: '' }, agents }, false],
  // `agents` is optional on the wire: a daemon built before it shipped omits it and still passes.
  [{ flux, env, harnessConfig }, true],
  [{ flux, env, harnessConfig, agents: undefined }, true],
  // Tool policy rides on a saved Agent (ADR 0023 § 4).
  [{ flux, env, harnessConfig, agents: [{ name: 'a', tools: { mode: 'all' } }] }, true],
  [{ flux, env, harnessConfig, agents: [{ name: 'a', tools: { mode: 'none' } }] }, true],
  [
    { flux, env, harnessConfig, agents: [{ name: 'a', tools: { mode: 'deny', list: ['Bash'] } }] },
    true,
  ],
  [
    { flux, env, harnessConfig, agents: [{ name: 'a', tools: { mode: 'allow', list: ['Read'] } }] },
    true,
  ],
  [
    { flux, env, harnessConfig, agents: [{ name: 'a', tools: { mode: 'allow', list: [] } }] },
    false,
  ],
  [
    { flux, env, harnessConfig, agents: [{ name: 'a', tools: { mode: 'all', list: ['Bash'] } }] },
    false,
  ],
  // A manager Agent (ADR 0025) is a boolean opt-in; omitted when off, never `false` on the wire.
  [{ flux, env, harnessConfig, agents: [{ name: 'a', manager: true }] }, true],
  [{ flux, env, harnessConfig, agents: [{ name: 'a', manager: 'yes' }] }, false],
  [{ flux, env, harnessConfig, agents: [{ name: '' }] }, false],
  [{ flux, env, harnessConfig, agents: [{ name: 'a' }, { name: 'a' }] }, false],
  [{ flux, env, harnessConfig, agents: {} }, false],
  // `chain` Agents (ADR 0042 § 1) are a top-level list of unique names, optional on the wire.
  [{ flux, env, harnessConfig, agents, chainAgents: ['reviewer'] }, true],
  [{ flux, env, harnessConfig, agents, chainAgents: [] }, true],
  [{ flux, env, harnessConfig, agents, chainAgents: ['a', 'a'] }, false],
  [{ flux, env, harnessConfig, agents, chainAgents: [''] }, false],
  [{ flux, env, harnessConfig, agents, chainAgents: 'reviewer' }, false],
  // A key this build does not know passes, so a later top-level field never fails a cached guard.
  [{ flux, env, harnessConfig, later: 1 }, true],
  [{ flux, env }, false],
  [{ env, harnessConfig }, false],
  [{ flux, harnessConfig }, false],
  [null, false],
])('settings.is(%j) is %s', (value, expected) => {
  expect(settings.is(value)).toBe(expected);
});

test.each([
  [{}, true],
  [{ flux: {} }, true],
  [{ flux: { reposDir: '/r' } }, true],
  [{ flux: { defaultHarness: 'pi', notifyOnAsk: false } }, true],
  [{ harnessConfig: { settingsJson: '{"a":1}' } }, true],
  [{ harnessConfig: { claudeMd: 'x' }, flux: { notifyOnIdle: true, notifyOnDone: true } }, true],
  [{ agents: [] }, true],
  [{ agents: [{ name: 'a' }, { name: 'b', harness: 'pi', role: 'r' }] }, true],
  [{ flux: { defaultHarness: 'gpt' } }, false],
  [{ flux: { reposDir: null } }, false],
  [{ flux: { notifyOnAsk: 1 } }, false],
  [{ flux: { notifyOnIdle: 'yes' } }, false],
  [{ flux: { notifyOnDone: 0 } }, false],
  [{ flux: { contextHighTokens: 200_000, contextRedTokens: 400_000 } }, true],
  [{ flux: { contextRedTokens: 1.5 } }, false],
  [{ flux: { contextHighTokens: -1 } }, false],
  [{ flux: { contextDenyTokens: 250_000 } }, true],
  [{ flux: { contextDenyTokens: 0 } }, false],
  [{ flux: { askTool: false } }, true],
  [{ flux: { askTool: 0 } }, false],
  [{ flux: { sharedFolder: '/srv/files' } }, true],
  [{ flux: { sharedFolder: false } }, false],
  // Quiet pushes (ADR 0060 § 3): null clears quiet hours and a mute; windows are 0 to 120.
  [{ flux: { quietHours: { from: '22:00', to: '07:30' }, mutedUntil: null } }, true],
  [{ flux: { quietHours: null, mutedUntil: '2026-12-12T12:00:00Z' } }, true],
  [{ flux: { quietHours: { from: '24:00', to: '07:00' } } }, false],
  [{ flux: { quietHours: { from: '7:00', to: '08:00' } } }, false],
  [{ flux: { quietHours: { from: '22:00', to: '07:00', tz: 'x' } } }, false],
  [{ flux: { mutedUntil: 'soon' } }, false],
  [{ flux: { mutedUntil: '2026' } }, false],
  [{ flux: { mutedUntil: '2026-12-12T12:00:00' } }, false],
  [{ flux: { mutedUntil: '2026-12-12T12:00:00.000+01:00' } }, true],
  [{ flux: { mutedUntil: '2026-13-45T12:00:00Z' } }, false],
  [{ flux: { quietHours: { from: '22:00', to: '22:00' } } }, false],
  [{ flux: { activeWindowMinutes: 0, pushDelayMinutes: 120 } }, true],
  [{ flux: { pushDelayMinutes: 121 } }, false],
  [{ flux: { activeWindowMinutes: 1.5 } }, false],
  [{ flux: 'all' }, false],
  [{ harnessConfig: { claudeMd: 1 } }, false],
  [{ harnessConfig: { settingsJson: {} } }, false],
  [{ harnessConfig: [] }, false],
  [{ agents: [{ name: 'a' }, { name: 'a' }] }, false],
  [{ agents: [{ name: 42 }] }, false],
  [{ agents: [{ name: 'a', harness: 'gpt' }] }, false],
  [{ agents: [{ name: 'a', model: '' }] }, false],
  [{ agents: [{ name: 'a', effort: '' }] }, false],
  [{ agents: [{ name: 'a', role: '' }] }, false],
  [{ agents: [{ name: 'a', manager: true }] }, true],
  [{ agents: [{ name: 'a', manager: 1 }] }, false],
  [{ agents: [{ name: 'a', tools: { mode: 'none' } }] }, true],
  [{ agents: [{ name: 'a', tools: { mode: 'deny', list: ['Bash', 'Edit'] } }] }, true],
  [{ agents: [{ name: 'a', tools: { mode: 'deny' } }] }, false],
  [{ agents: [{ name: 'a', tools: { mode: 'allow', list: [''] } }] }, false],
  [{ agents: [{ name: 'a', tools: { mode: 'allow', list: 'Bash' } }] }, false],
  [{ agents: [{ name: 'a', tools: { mode: 'none', list: ['Bash'] } }] }, false],
  [{ agents: [{ name: 'a', tools: { mode: 'read' } }] }, false],
  [{ agents: [{ name: 'a', tools: { mode: 'all', extra: 1 } }] }, false],
  [{ agents: [{ name: 'a', tools: 'all' }] }, false],
  [{ agents: [{ name: 'a', extra: 1 }] }, false],
  [{ agents: {} }, false],
  [{ chainAgents: [] }, true],
  [{ chainAgents: ['a', 'b'], agents: [{ name: 'a' }] }, true],
  [{ chainAgents: ['a', 'a'] }, false],
  [{ chainAgents: [1] }, false],
  [[], false],
  [{ env: {} }, false],
  [{ flux: { reposDir: '/r', repoDir: '/x' } }, false],
  [{ harnessConfig: { claudeMd: '', extra: 1 } }, false],
])('settings.isPatch(%j) is %s', (value, expected) => {
  expect(settings.isPatch(value)).toBe(expected);
});
