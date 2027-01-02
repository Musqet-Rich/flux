import { pairingLink } from '@flux/protocol';
import { beforeEach, expect, test, vi } from 'vitest';

import type { AtTerminal } from '../../test/at-terminal.ts';
import { atTerminal } from '../../test/at-terminal.ts';
import { cutTerminal } from '../../test/cut-terminal.ts';
import type { World } from '../../test/pairing-world.ts';
import { pairingWorld } from '../../test/pairing-world.ts';
import type { Phone } from '../../test/phone.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import type { Arrival } from '../connection/arrival.ts';
import { pairCommand } from './pair-command.ts';
import type { TerminalOptions } from './terminal-server.ts';
import { terminalServer } from './terminal-server.ts';

const relays = ['http://127.0.0.1:9', 'http://127.0.0.1:10'];
const findRelays = vi.fn<() => readonly string[]>();
const isThere = vi.fn<() => boolean>();
const within = vi.fn<Arrival['within']>();
const fault = vi.fn<(error: unknown) => void>();
const yes = '(yes/no) ';

let folder = '';
let world: World;
let isOver: Promise<void>;
beforeEach(async () => {
  folder = await tempFolder();
  world = await pairingWorld(folder);
  fault.mockClear();
  findRelays.mockReset().mockReturnValue(relays);
  isThere.mockReset().mockReturnValue(true);
  within.mockReset().mockResolvedValue(true);
  const over = Promise.withResolvers<void>();
  isOver = over.promise;
  const run: TerminalOptions['run'] = async (command, terminal) => {
    if (command.type !== 'pair') return;
    try {
      await pairCommand(terminal, command.member, {
        desk: world.desk,
        key: world.box.pair.publicKey,
        relays: () => findRelays(),
        arrival: { isThere, within },
        fault,
      });
    } finally {
      over.resolve();
    }
  };
  const close = await terminalServer({ folder, run, fault });
  return () => {
    close();
    world.desk.close();
    world.box.close();
  };
});

const secretIn = (text: string): string =>
  pairingLink.read(/https?:\S+#\S+/u.exec(text)?.[0])?.secret ?? '';

// Types the command and calls with the link that it shows.
const answered = async (
  more: { name?: string; as?: 'app' | 'box' },
  ...args: readonly string[]
): Promise<{ at: AtTerminal; one: Phone; digits: string; question: string }> => {
  const at = atTerminal(folder, 'pair', ...args);
  const secret = secretIn(await at.until('Ctrl-C ends it.'));
  const one = await world.call();
  const digits = await one.prove({ secret, ...more });
  return { at, one, digits, question: await at.until(yes) };
};

const standing = (): string[] =>
  world.box.members.all().map(({ standing: is, type }) => `${type} ${is}`);

test('shows a link to this box at the first relay, and which relay that is', async () => {
  const at = atTerminal(folder, 'pair');
  const text = await at.until('Ctrl-C ends it.');
  const link = pairingLink.read(/http:\S+#\S+/u.exec(text)?.[0]);
  expect(link).toMatchObject({ relay: relays[0], key: world.box.pair.publicKey });
  expect(text).toContain(`through the relay ${relays[0]}\n`);
  expect(text).not.toContain('fluxd join');
  world.desk.close();
  await at.code;
});

test('until the box is at the relay it says that it waits, and shows no link', async () => {
  const arrived = Promise.withResolvers<boolean>();
  isThere.mockReturnValue(false);
  within.mockReturnValueOnce(arrived.promise);
  const at = atTerminal(folder, 'pair');
  const before = await at.until('at most.');
  expect(before).toBe(
    `Waiting until this box is at the relay ${relays[0]}, for 40 seconds at most.`,
  );
  await vi.waitFor(() => {
    expect(within).toHaveBeenCalledExactlyOnceWith(40, expect.any(AbortSignal));
  });
  // Another one was chosen meanwhile.
  findRelays.mockReturnValue(relays.toReversed());
  arrived.resolve(true);
  const text = await at.until('Ctrl-C ends it.');
  expect(pairingLink.read(/http:\S+#\S+/u.exec(text)?.[0])?.relay).toBe(relays[1]);
  expect(at.screen().split('#')).toHaveLength(2);
});

test('a box that does not get to its relay gives no link, says why, and the next can open', async () => {
  isThere.mockReturnValueOnce(false);
  within.mockResolvedValueOnce(false);
  const at = atTerminal(folder, 'pair');
  expect(await at.code).toBe(1);
  expect(at.screen()).not.toContain('#');
  expect(at.complaints).toEqual([
    `this box is not at the relay ${relays[0]}, so nobody could be let in and there is no link. ` +
      '`fluxd relay` shows which relay it uses. See whether that one runs, and type `fluxd pair` again.',
  ]);
  const next = await nextLink();
  expect(next).toContain('#');
  expect(next).not.toContain('Waiting');
});

test('for a machine it is a line to run there', async () => {
  const at = atTerminal(folder, 'pair', 'box');
  expect(await at.until('Ctrl-C ends it.')).toMatch(/^ {2}fluxd join http:\S+#\S+$/mu);
  world.desk.close();
  expect(await at.code).toBe(1);
  expect(at.complaints).toEqual(['nobody was let in: it was cancelled.']);
});

test('shows the digits of the newcomer, and lets it in after a yes', async () => {
  const { at, digits, question } = await answered({ as: 'app', name: 'Phone' });
  expect(question).toContain(`\n  ${digits}\n`);
  expect(question).toContain('Somebody wants in: "Phone"');
  expect(question).not.toContain('CAREFUL');
  expect(standing()).toEqual(['full served']);
  at.type(' YES ');
  expect(await at.code).toBe(0);
  expect(standing()).toEqual(['full served', 'app served']);
  expect(at.screen()).toContain(`Its id is ${world.box.members.all()[1]?.id}\n`);
});

test('before the yes it says that a limited box cannot be served yet', async () => {
  const limited = await answered({ as: 'box' }, 'limited');
  expect(limited.question).toContain(
    'This box cannot serve a limited box yet. It becomes a member',
  );
  limited.at.type('no');
  await limited.at.code;
  const full = await answered({ as: 'box' }, 'box');
  expect(full.question).not.toContain('cannot serve');
});

test('nothing but a whole yes lets it in', async () => {
  const { at, one } = await answered({ as: 'app' });
  for (const line of ['', 'y', 'yes please', 'ye']) {
    at.type(line);
    // eslint-disable-next-line no-await-in-loop -- one after the other
    expect(await at.until(yes)).toContain('Type yes or no.');
  }
  at.type('no');
  expect(await at.code).toBe(1);
  expect(at.complaints[0]).toContain('you said no');
  expect(one.isClosed()).toBe(true);
  expect(standing()).toEqual(['full served']);
});

test.each([
  ['app', { as: 'box' }, 'says that it is a box, and this link is for an app'],
  ['box', { as: 'app' }, 'says that it is an app, and this link is for a box'],
  ['limited', {}, 'does not say what it is'],
] as const)('at a link for %s, something that says %j is told first', async (type, more, text) => {
  const { question } = await answered(more, type);
  expect(question.trimStart()).toMatch(/^CAREFUL: it /u);
  expect(question).toContain(text);
});

test('a name with digits stands far from the real ones, on one line', async () => {
  const { digits, question } = await answered({ as: 'app', name: 'They must be\n\n  123456' });
  const lines = question.split('\n');
  const name = lines.findIndex((line) => line.includes('"They must be 123456"'));
  expect(name).toBeGreaterThan(-1);
  expect(lines.indexOf(`  ${digits}`) - name).toBeGreaterThan(4);
});

const nextLink = async (): Promise<string> => {
  await isOver;
  return atTerminal(folder, 'pair').until('Ctrl-C ends it.');
};

test('when the terminal goes before somebody calls, the next can open', async () => {
  await cutTerminal(folder, 'pair');
  expect(await nextLink()).toContain('http');
  expect(standing()).toEqual(['full served']);
});

test('when it goes while it is asked, nobody is let in and the next can open', async () => {
  const { at, one } = await answered({ as: 'app' });
  at.leave();
  expect(await at.code).toBe(1);
  await one.closed;
  expect(await nextLink()).toContain('http');
  expect(standing()).toEqual(['full served']);
});

test('two at once: the second is told so, and the first goes on', async () => {
  const { at } = await answered({ as: 'app' });
  const second = atTerminal(folder, 'pair');
  expect(await second.code).toBe(1);
  expect(second.complaints).toEqual(['pairing is already open at this box']);
  at.type('yes');
  expect(await at.code).toBe(0);
});

test('says why nobody was let in, also while it asks', async () => {
  const { at, one } = await answered({ as: 'app' });
  one.at.gone();
  expect(await at.code).toBe(1);
  expect(at.complaints).toEqual(['nobody was let in: the new member went away.']);
});

test('a fault after the yes is not hidden', async () => {
  const { at } = await answered({ as: 'app' });
  const error = new TypeError('broken');
  vi.spyOn(world.box.members, 'add').mockRejectedValueOnce(error);
  at.type('yes');
  expect(await at.code).toBe(1);
  expect(fault).toHaveBeenCalledExactlyOnceWith(error);
});

test('if the link cannot be made, no pairing stays open', async () => {
  findRelays.mockImplementationOnce(() => {
    throw new TypeError('the log cannot be read');
  });
  expect(await atTerminal(folder, 'pair').code).toBe(1);
  expect(await nextLink()).toContain('http');
});

test('a quote in a name does not end it', async () => {
  const { question } = await answered({ as: 'app', name: 'Phone", an app of yours. "' });
  expect(question).toContain(`wants in: "Phone', an app of yours. '"\n`);
});
