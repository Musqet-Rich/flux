import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from 'vitest';

import { isWhole } from '../src/install/is-whole.ts';
import { type InstallWorld, version } from './install-world.ts';

const modeOf = (path: string): number => lstatSync(path).mode % 0o1000;

// Holds what an installation made against the release, down to the rights.
export const looksInstalled = ({ places, github, starter: text }: InstallWorld): void => {
  const { program, versions, starter, inForce, list, link } = places;
  expect(isWhole(join(versions, version), version, github.keys)).toBe(true);
  expect(readFileSync(inForce, 'utf8')).toBe(`current ${version} 24.11.0\nhighest ${version}\n`);
  expect(readFileSync(starter, 'utf8')).toBe(text);
  expect(readlinkSync(link)).toBe(starter);
  for (const path of [program, versions, join(versions, version), starter]) {
    expect(modeOf(path)).toBe(0o700);
  }
  for (const path of [inForce, list, join(versions, version, 'fluxd.mjs')]) {
    expect(modeOf(path)).toBe(0o600);
  }
};
