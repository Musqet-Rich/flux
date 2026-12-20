import { access, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { createMcpConfig } from './create-mcp-config.ts';

// Under Vitest this module is the .ts source, so the entry is the .ts sibling (the built daemon's
// .mjs sibling is covered by test/built-daemon.test.ts). It must exist.
const fluxEntry = fileURLToPath(new URL('./flux-mcp.ts', import.meta.url));

const fluxServer = {
  command: process.execPath,
  args: [fluxEntry],
  env: { FLUX_CONTROL_SOCKET: '/tmp/x.sock', FLUX_SESSION: 's1' },
};

test('a non-manager session gets a single flux server, byte-identical to today', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'flux-mcp-cfg-'));
  const configFor = createMcpConfig({ dataDir, controlSocket: '/tmp/x.sock' });
  const path = configFor('s1', false);
  expect(path).toBe(join(dataDir, 'mcp', 's1.json'));
  const raw = await readFile(path, 'utf8');
  await access(fluxEntry);
  expect(JSON.parse(raw)).toEqual({ mcpServers: { flux: fluxServer } });
  // Byte-identical to the pre-ADR-0025 shape: a single `flux` server, no `flux-manager` key.
  expect(raw).toBe(`${JSON.stringify({ mcpServers: { flux: fluxServer } }, null, 2)}\n`);
});

test('a manager session also gets the flux-manager server: the same entry with --manager', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'flux-mcp-cfg-'));
  const configFor = createMcpConfig({ dataDir, controlSocket: '/tmp/x.sock' });
  const config: unknown = JSON.parse(await readFile(configFor('s1', true), 'utf8'));
  expect(config).toEqual({
    mcpServers: {
      flux: fluxServer,
      'flux-manager': {
        command: process.execPath,
        args: [fluxEntry, '--manager'],
        env: { FLUX_CONTROL_SOCKET: '/tmp/x.sock', FLUX_SESSION: 's1' },
      },
    },
  });
});

test('a chain manager starts both servers with --chain (ADR 0042 § 3)', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'flux-mcp-cfg-'));
  const configFor = createMcpConfig({ dataDir, controlSocket: '/tmp/x.sock' });
  const config: unknown = JSON.parse(await readFile(configFor('s1', true, true), 'utf8'));
  expect(config).toMatchObject({
    mcpServers: {
      flux: { args: [fluxEntry, '--chain'] },
      'flux-manager': { args: [fluxEntry, '--manager', '--chain'] },
    },
  });
});

test('the ask-tool switch off starts the flux server with --no-ask, once', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'flux-mcp-cfg-'));
  const configFor = createMcpConfig({ dataDir, controlSocket: '/tmp/x.sock' });
  const plain: unknown = JSON.parse(await readFile(configFor('s1', true, false, false), 'utf8'));
  expect(plain).toMatchObject({
    mcpServers: {
      flux: { args: [fluxEntry, '--no-ask'] },
      'flux-manager': { args: [fluxEntry, '--manager'] },
    },
  });
  // A chain manager's --chain already drops it.
  const chain: unknown = JSON.parse(await readFile(configFor('s1', false, true, false), 'utf8'));
  expect(chain).toEqual({ mcpServers: { flux: { ...fluxServer, args: [fluxEntry, '--chain'] } } });
});

// ADR 0063 § 4: a session with a parent lists flux_report; its manager server is unchanged.
test('a managed session starts the flux server with --managed, after the other flags', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'flux-mcp-cfg-'));
  const configFor = createMcpConfig({ dataDir, controlSocket: '/tmp/x.sock' });
  const lead: unknown = JSON.parse(await readFile(configFor('s1', true, true, true, true), 'utf8'));
  expect(lead).toMatchObject({
    mcpServers: {
      flux: { args: [fluxEntry, '--chain', '--managed'] },
      'flux-manager': { args: [fluxEntry, '--manager', '--chain'] },
    },
  });
  const builder: unknown = JSON.parse(
    await readFile(configFor('s1', false, false, false, true), 'utf8'),
  );
  expect(builder).toEqual({
    mcpServers: { flux: { ...fluxServer, args: [fluxEntry, '--no-ask', '--managed'] } },
  });
});
