import assert from 'node:assert/strict';
import { chmodSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import type { Page } from '../page.ts';
import { leftOnMac } from './left-on-mac.ts';
import { letInOnMac } from './let-in-on-mac.ts';
import { type RealMac, realMac } from './real-mac.ts';
import type { World } from './releasing.ts';
import { typeOnMac } from './type-on-mac.ts';

export interface NewMac extends RealMac {
  // Types a line that has to succeed, and gives what it said.
  readonly type: (line: string) => Promise<string>;
  // Starts a relay, and pairs a browser there with the fluxd that runs.
  readonly letIn: () => Promise<Page>;
  // Breaks the program of this version on the disk.
  readonly damage: (version: string) => void;
  // What there is of an installation.
  readonly left: () => string[];
}

// A Mac of GitHub's without fluxd.
export const newMac = (t: TestContext, world: World): NewMac => {
  const mac = realMac(t, world);
  const { program: place } = mac.installed;
  return {
    ...mac,
    left: () => leftOnMac(mac.installed),
    damage: (version) => {
      const versions = join(place, 'versions');
      const folder = readdirSync(versions).find((name) => name.includes(version));
      assert.ok(folder !== undefined, `${version} has a folder`);
      const text = join(versions, folder, 'fluxd.mjs');
      chmodSync(text, 0o600);
      writeFileSync(text, '}\n');
    },
    letIn: () => letInOnMac(t, mac.open, mac.installed.data),
    type: typeOnMac(t, mac.open),
  };
};
