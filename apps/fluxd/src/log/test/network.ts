import { entry } from '@flux/protocol';

import { compare } from './compare.ts';
import type { Machine } from './machine.ts';
import type { Net } from './net.ts';
import type { Random } from './random.ts';

// Who is in the model's network and who is connected. Boxes tell each other whom they know to be
// removed before anything else, and serve nobody who is.

export interface Network {
  lines: Net;
  dice: Random;
  machines: Machine[];
  // What each entry has to be, by its place.
  written: Map<string, string>;
}

const membersOf = ({ machines }: Network): Machine[] =>
  machines.filter(({ stage }) => stage === 'member');

const areFriends = (one: Machine, other: Machine): boolean =>
  one.rules.serves(other.id) && other.rules.serves(one.id);

// What a box has heard goes on to all it is connected to, and whoever is out is cut off.
const spread = (network: Network, from: Machine): void => {
  const { lines, machines } = network;
  for (const other of machines) {
    if (!lines.isJoined(from.id, other.id)) continue;
    const before = other.rules.records().length;
    other.rules.hear(from.rules.records());
    if (!areFriends(from, other)) lines.cut(from.id, other.id);
    if (other.rules.records().length > before) spread(network, other);
  }
};

const connect = (network: Network, one: Machine, other: Machine): void => {
  const { lines } = network;
  if (one === other || lines.isJoined(one.id, other.id)) return;
  one.rules.hear(other.rules.records());
  other.rules.hear(one.rules.records());
  spread(network, one);
  spread(network, other);
  if (!areFriends(one, other)) return;
  one.store.met(other.id, other.clock());
  other.store.met(one.id, one.clock());
  lines.join(one.id, other.id);
};

const connectAll = (network: Network): void => {
  const members = membersOf(network);
  for (const one of members) for (const other of members) connect(network, one, other);
  network.lines.settle(network.dice);
};

// Its values start afresh: only what belongs to its sessions comes with it.
const join = ({ written }: Network, one: Machine): void => {
  if (one.stage !== 'new') return;
  for (const [place, text] of Object.entries(compare.entries(one))) {
    const reading = entry.read(text);
    if (!reading.ok || reading.value.type === 'hole') continue;
    const { log, seq, session } = reading.value;
    if (session === undefined) written.set(place, entry.writeHole(log, seq));
  }
  one.store.keepSessionsOnly();
  one.stage = 'member';
  one.introduce();
  // An older copy of the file is that of a box which has not joined.
  one.backUp();
};

// `one` hears of it first. Whoever does not know yet still serves `other`, until it does.
const remove = (network: Network, one: Machine, other: Machine): void => {
  // Two have to be left, or there is nothing to compare.
  if (one === other || membersOf(network).length < 3) return;
  if (one.stage !== 'member' || other.stage !== 'member') return;
  one.rules.remove(other.id);
  other.stage = 'out';
  spread(network, one);
};

// With a new id, and with all it had (1-log, 3.8).
const comeBack = ({ lines, machines }: Network, id: string): void => {
  const one = machines.find(({ stage }) => stage === 'out');
  if (one === undefined) return;
  lines.remove(one.id);
  one.id = id;
  one.restart('now');
  one.stage = 'member';
  one.backUp();
};

export const network = { membersOf, connect, connectAll, join, remove, comeBack };
