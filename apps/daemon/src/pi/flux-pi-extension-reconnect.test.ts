import { afterEach, expect, test } from 'vitest';

import { controlRestartRig } from '../../test/control-restart-rig.ts';
import { controlLost } from '../control-lost.ts';
import { prTools } from '../pr-tools.ts';
import type { PiExtensionApi } from './flux-pi-extension.ts';
import fluxPiExtension from './flux-pi-extension.ts';

// A daemon restart under a pi tool call, as flux-mcp-reconnect.test.ts has it for flux-mcp: the
// real pi extension over a real control socket that closes mid-call and listens again. No call is
// made again: one with an effect is told the daemon went, and flux_pr is told to read again.

type Tool = Parameters<PiExtensionApi['registerTool']>[0];
const savedEnv = { ...process.env };

afterEach(() => {
  process.env = { ...savedEnv };
});

const tool = (name: string): Tool => {
  const registered: Record<string, Tool> = {};
  fluxPiExtension({
    registerTool: (definition) => {
      registered[definition.name] = definition;
    },
  });
  return registered[name] ?? expect.unreachable(`${name} is not registered`);
};

test.each([
  ['flux_notify', { summary: 'half way', level: 'info' }],
  ['flux_ask', { question: 'Deploy now?' }],
])(
  '%s cut off by a restart says the daemon went and the call may not have landed, and is not retried',
  async (name, args) => {
    // A daemon that never answers: only the restart ends the call.
    const daemon = await controlRestartRig.daemon(() => new Promise(() => {}));
    process.env['FLUX_CONTROL_SOCKET'] = daemon.path;
    process.env['FLUX_SESSION'] = 's1';
    const call = tool(name).execute('t', args, new AbortController().signal);
    await daemon.arrival(0);
    await daemon.stop();
    await expect(call).rejects.toThrow(controlLost.dropped().message);
    await daemon.start();
    expect(daemon.count()).toBe(1);
    await daemon.stop();
  },
);

test('flux_pr cut off by a restart says to read again, as a result, and is not retried', async () => {
  const daemon = await controlRestartRig.daemon(() => new Promise(() => {}));
  process.env['FLUX_CONTROL_SOCKET'] = daemon.path;
  process.env['FLUX_SESSION'] = 's1';
  const call = tool('flux_pr').execute('t', { pr: 'o/r#7' }, new AbortController().signal);
  await daemon.arrival(0);
  await daemon.stop();
  expect(await call).toEqual({ content: [{ type: 'text', text: prTools.reread }], details: {} });
  await daemon.start();
  expect(daemon.count()).toBe(1);
  await daemon.stop();
});
