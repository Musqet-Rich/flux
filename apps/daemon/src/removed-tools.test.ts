import { expect, test } from 'vitest';

import { manualSections } from './help/manual-sections.ts';
import { managerTools } from './manager-tools.ts';
import { prTools } from './pr-tools.ts';
import { removedTools } from './removed-tools.ts';
import { tierTools } from './tier-tools.ts';

// ADR 0063 § 12.2: every tool 2.0 removed is a stub on exactly one server, and the stubs are the
// names the manual's "Changes in 2.0" section maps, no more and no fewer.

const names = (stubs: readonly { name: string }[]): string[] => stubs.map((s) => s.name);
const floor = names(removedTools.floorStubs(false));
const manager = names(removedTools.managerStubs());

test('the stubs are the removed names the manual maps, each on one server', () => {
  const changes = String(manualSections.find((s) => s.title === 'Changes in 2.0')?.body);
  const mapped = [...new Set(changes.match(/\bflux_[a-z_]+/gu))];
  const live = new Set([
    ...names(managerTools.tools),
    ...prTools.names,
    ...names(tierTools.listed(true)),
    ...names(tierTools.listed(false)),
  ]);
  const removed = mapped.filter((name) => !live.has(name));
  expect([...floor, ...manager].toSorted()).toEqual(removed.toSorted());
  expect(floor.filter((name) => manager.includes(name))).toEqual([]);
});

test('a managed and a top-level session list the same floor stubs', () => {
  expect(names(removedTools.floorStubs(true))).toEqual(floor);
});

test('a stub says it was removed and names its replacement in the error', () => {
  for (const stub of removedTools.managerStubs()) {
    expect(stub.description).toMatch(/^Removed in 2\.0: .+\.$/u);
    expect(removedTools.managerError(stub.name)).toBe(
      `${stub.name} was removed in Flux 2.0: ${stub.description.slice('Removed in 2.0: '.length)}`,
    );
  }
  expect(removedTools.floorError('flux_pr_status', true)).toBe(
    'flux_pr_status was removed in Flux 2.0: call flux_pr.',
  );
});

test('a live name, an unknown one or a non-string is no removed tool', () => {
  for (const name of ['flux_pr', 'flux_report', 'flux_send', 'nope', 'toString', 7, undefined]) {
    expect(removedTools.floorError(name, false)).toBeNull();
    expect(removedTools.managerError(name)).toBeNull();
  }
  // A manager name is not a floor stub, nor the other way round.
  expect(removedTools.floorError('flux_session_open', false)).toBeNull();
  expect(removedTools.managerError('flux_ask')).toBeNull();
});
