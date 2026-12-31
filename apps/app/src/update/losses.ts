import { commandFacts } from '../chat/command-facts.ts';
import type { AppParts } from '../page/app-parts.ts';
import { onItsWay } from '../start/on-its-way.ts';
import { carryOver } from './carry-over.ts';

type Parts = Parameters<typeof onItsWay>[0] &
  Pick<AppParts, 'attached' | 'fresh' | 'edits' | 'connection' | 'drafts' | 'changes' | 'served'>;

// All that `carryOver` would hand on.
const allWritten = 'all that you have written';

// Such as a command at the terminal: it is in its field alone.
const isTyped = (page: ParentNode): boolean =>
  [...page.querySelectorAll<HTMLInputElement>('.page input[type="text"]')].some(
    (field) => field.value.trim() !== '' && field.closest('[data-kept]') === null,
  );

// What a person would lose with this page, in words that go into a sentence. All else that is written is
// handed on by `carryOver`, unless this browser keeps nothing.
const of = (parts: Parts, page: ParentNode): string[] => {
  const { attached, fresh, edits, connection, served } = parts;
  const isUnsent = connection.commands
    .now()
    .some(({ name, state }) => name === 'session.send' && commandFacts.isLost(state));
  const isGoing =
    fresh.starting.now().is === 'sent' || onItsWay(parts).some(({ isBusy }) => isBusy);
  const isKept = !carryOver.hasAny(parts) || served.keeps(carryOver.take(parts));
  const all: [is: boolean, what: string][] = [
    [!isKept, allWritten],
    [attached.hasAny(), 'the files that you added'],
    [fresh.repo.now().is !== 'none', 'the repo that you chose for a new session'],
    [edits.now().length > 0, 'your change of a message that waits'],
    [isUnsent, 'a message that was not sent'],
    [isGoing, 'what is still on its way to your box'],
    [isTyped(page), 'what you typed in a field on this page'],
  ];
  return all.flatMap(([is, what]) => (is ? [what] : []));
};

export const losses = { allWritten, of };
