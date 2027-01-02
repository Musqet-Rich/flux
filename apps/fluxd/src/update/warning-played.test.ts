import type { EntryBodies, EntryKind, QueueItem } from '@flux/protocol';
import { beforeEach, expect, test } from 'vitest';

import type { CheckApp } from '../../../../packages/pretend-fluxd/src/checks/check-app.ts';
import { type AtTerminal, atTerminal } from '../../test/at-terminal.ts';
import { type ServiceAtRelay, serviceAtRelay } from '../../test/service-at-relay.ts';
import { nextVersion, oldVersion } from '../../test/service-to-update.ts';

// An agent is in a tool as its box is updated, with the programs as they are built: fluxd as its service runs
// it, but without launchd, the relay, an app, and an agent that is a process of its own.

const patience = 30_000;
const warning = expect.stringContaining('Flux on this computer is about to be updated.') as string;
const carryOn = expect.stringContaining('Now carry on where you stopped.') as string;

let world: ServiceAtRelay;
let session: string;
let turn: string;
beforeEach(async () => {
  world = await serviceAtRelay();
  session = await world.app.begin('build it');
  turn = await world.app.running(session);
  // Before that it may have read nothing yet, and what it has not read is given again after the update.
  await world.app.page(session);
  await world.app.wait('a tool that runs', () =>
    world.app.live('tool').find(({ state }) => state === 'running'),
  );
}, patience);

const update = (...more: readonly string[]): AtTerminal =>
  atTerminal(world.env.FLUXD_DATA, 'update', ...more);

const warningsIn = (all: readonly QueueItem[]): QueueItem[] =>
  all.filter(({ what }) => what === 'update');

const inChat = async <K extends EntryKind>(by: CheckApp, kind: K): Promise<EntryBodies[K][]> => {
  const { entries } = await by.page(session);
  return entries.filter((one) => one.kind === kind).map(({ body }) => body as EntryBodies[K]);
};

// What the agent has read once the next fluxd has it answer one more message. Whatever still waited is given
// before that, or with it.
const readAfter = async (by: CheckApp): Promise<string[]> => {
  const id = await by.say(session, 'and now');
  await by.wait('the end of the turn with it', () =>
    by.bodies('turn.ended', session).find(({ read }) => read.includes(id)),
  );
  return world.read();
};

test(
  'it is warned once and reads that in its turn, no other turn begins, and the update goes on',
  async () => {
    const { app, afterIt, read, letGo, inForce, service } = world;
    const at = update();
    const { id } = await app.wait('a warning', () => warningsIn(app.bodies('queue', session))[0]);
    expect(at.screen()).toContain('Waiting for one session at work');
    // Its tool still runs.
    expect(read()).toEqual(['build it']);
    letGo();
    expect([await at.code, at.complaints]).toEqual([0, []]);

    const later = await afterIt();
    expect(inForce()).toContain(`current ${nextVersion} 24.11.0\nbefore ${oldVersion} 24.11.0\n`);
    expect(await readAfter(later)).toEqual(['build it', warning, 'and now']);
    expect(await inChat(later, 'turn.ended')).toMatchObject([
      { turn, how: 'finished', read: [expect.any(String), id] },
      { how: 'finished', read: [expect.any(String)] },
    ]);
    expect(warningsIn(await inChat(later, 'queue'))).toMatchObject([{ id, turn }]);
    expect(service.ends).toEqual([0]);
  },
  patience,
);

test(
  'with `--now` it is not warned: its turn is cut, and it carries on after the update',
  async () => {
    const { afterIt, inForce, service } = world;
    const at = update('--now');
    expect([await at.code, at.complaints]).toEqual([0, []]);
    expect(at.screen()).not.toContain('Waiting for');

    const later = await afterIt();
    expect(inForce()).toContain(`current ${nextVersion} 24.11.0\n`);
    expect(await readAfter(later)).toEqual(['build it', carryOn, 'and now']);
    expect(await inChat(later, 'turn.ended')).toMatchObject([
      { turn, how: 'cut' },
      { how: 'finished' },
      { how: 'finished' },
    ]);
    expect(warningsIn(await inChat(later, 'queue'))).toEqual([]);
    expect(service.ends).toEqual([0]);
  },
  patience,
);
