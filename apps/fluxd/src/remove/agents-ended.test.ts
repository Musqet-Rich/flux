import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test, vi } from 'vitest';

import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { removeWorld } from '../../test/remove-world.ts';
import { serviceLeft } from '../../test/service-left.ts';
import { serviceFile } from '../service/service-file.ts';
import type { ToRemove } from './to-remove.ts';

// What `fluxd remove` does and says about the programs of agents.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

test('what agents left is asked for once the service has ended, for this box and those set aside', async () => {
  const world = await removeWorld(installer);
  serviceLeft(world);
  const aside = `${world.data}.aside-1`;
  mkdirSync(aside);
  writeFileSync(join(aside, 'key'), `{"id":"${'b'.repeat(22)}"}`);
  const file = serviceFile.pathIn(world.home);
  const wasThere: boolean[] = [];
  const endAgents = vi.fn<ToRemove['endAgents']>(async (_, endFluxd) => {
    wasThere.push(existsSync(file));
    await endFluxd();
    wasThere.push(existsSync(file));
    return { ended: 2, running: [], others: ['process 9 is of another'] };
  });
  const { code, screen } = await world.remove({ endAgents });
  expect(endAgents.mock.calls.map(([boxes]) => boxes)).toEqual([
    new Set(['a'.repeat(22), 'b'.repeat(22)]),
  ]);
  expect(wasThere).toEqual([true, false]);
  expect(code).toBe(0);
  expect(screen).toContain('Of what agents had started:\n  process 9 is of another\n');
  expect(screen).toContain('\n2 programs that agents had started were ended.\n');
});

test('with a program that still runs it is not all done', async () => {
  const world = await removeWorld(installer);
  const still = 'process 9 (node) still runs. To end it: kill 9';
  const endAgents = (): Promise<{ ended: number; running: string[]; others: string[] }> =>
    Promise.resolve({ ended: 1, running: [still], others: [] });
  const { code, screen } = await world.remove({ endAgents });
  expect(code).toBe(1);
  expect(screen).toContain(`Of what agents had started:\n  ${still}\n1 program that an agent`);
});
