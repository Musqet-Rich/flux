import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';

import { type FluxdAt, installedAt, type Running } from './fluxd-program.ts';
import { type InstalledFluxd, installedFluxd, type Ran } from './installed-fluxd.ts';
import type { VersionBefore } from './version-before.ts';

export interface BuiltWorld {
  readonly installed: InstalledFluxd;
  // The same by its starter, with the data folder of this test.
  readonly fluxd: FluxdAt;
  readonly home: string;
  readonly data: string;
  // The version that was before is in force from now on, or the later one with the other to go back to.
  readonly putInForce: (which: 'before' | 'later') => void;
  // Starts fluxd, which has to be this version.
  readonly started: (version: string) => Promise<Running>;
  // Types a command, and gives what it said.
  readonly said: (...args: readonly string[]) => Promise<string>;
  // `fluxd update --back`.
  readonly back: () => Promise<Ran>;
}

// The later version, whose program is this bundle.
export const laterVersion = '3.99.0';

const nodeModules = fileURLToPath(new URL('../node_modules', import.meta.url));

// An installed fluxd with two versions whose programs are as they are built.
export const builtWorld = async (bundle: string, before: VersionBefore): Promise<BuiltWorld> => {
  const installed = await installedFluxd();
  const { home, program, starter } = installed;
  const data = join(home, 'data');
  const fluxd = installedAt(starter);
  // What the bundle does not have in it is found from there.
  symlinkSync(nodeModules, join(home, 'node_modules'));
  cpSync(before.files, join(program, 'versions', before.version), { recursive: true });
  installed.put(laterVersion, readFileSync(bundle, 'utf8'));
  mkdirSync(data, { mode: 0o700 });
  const older = `${before.version} 24.11.0`;
  return {
    installed,
    fluxd,
    home,
    data,
    putInForce: (which) => {
      if (which === 'before') installed.inForce(`current ${older}`);
      else {
        installed.inForce(
          `current ${laterVersion} 24.11.0`,
          `before ${older}`,
          `highest ${laterVersion}`,
        );
      }
    },
    started: async (version) => {
      const running = fluxd.run(home, data);
      await running.until('data folder');
      const args = execFileSync('ps', ['-ww', '-o', 'args=', '-p', String(running.child.pid)]);
      expect(String(args)).toContain(`/versions/${version}/fluxd.mjs`);
      return running;
    },
    said: async (...args) => {
      const { code, out, error } = await fluxd.run(home, data, ...args).ended;
      expect({ code, error }).toEqual({ code: 0, error: '' });
      return out;
    },
    back: () =>
      installed.run({ PATH: String(process.env['PATH']), FLUXD_DATA: data }, 'update', '--back'),
  };
};
