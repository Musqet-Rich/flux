import { expect } from 'vitest';

import type { InstallWorld } from './install-world.ts';
import type { Typed } from './start-installer.ts';

// What a script says that is refused. Holds that it changed nothing.
export const refused = async (world: InstallWorld, how: Typed = {}): Promise<string> => {
  const before = world.made();
  const { code, out, error } = await world.type(how);
  expect(code).toBe(1);
  expect(world.made()).toEqual(before);
  expect(world.left()).toEqual([]);
  return `${out}${error}`;
};
