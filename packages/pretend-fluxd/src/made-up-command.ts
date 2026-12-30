// What a made-up command says, piece by piece, and the code it ends with.
export interface MadeUpCommand {
  readonly pieces: readonly string[];
  // Milliseconds between two of them.
  readonly pace?: number;
  readonly code?: number;
}

const colour = (code: number, text: string): string => `\u{1B}[${String(code)}m${text}\u{1B}[0m`;

const status = `On branch main
Your branch is up to date with 'origin/main'.

Changes not staged for commit:
\t${colour(31, 'modified:   src/labels.ts')}
\t${colour(31, 'modified:   src/labels.test.ts')}

no changes added to commit
`;

const colours = `${[30, 31, 32, 33, 34, 35, 36, 37]
  .map((code) => `${colour(code, String(code))} ${colour(code + 60, String(code + 60))}`)
  .join(
    '\n',
  )}\n${colour(1, 'bold')} ${colour(4, 'underlined')} ${colour(7, 'the other way round')}\n`;

const progress = Array.from({ length: 20 }, (_, at) => `\rBuilding: ${String((at + 1) * 5)} %`);

// So many as a real box would let through, at most.
const linesTo = (last: number): string =>
  Array.from({ length: Math.min(last, 40_000) }, (_, at) => `${String(at + 1)}\n`).join('');

const known: Readonly<Record<string, MadeUpCommand>> = {
  true: { pieces: [] },
  ls: { pieces: ['README.md\ndocs\npackage.json\nsrc\n'] },
  'git status': { pieces: [status] },
  colours: { pieces: [colours] },
  build: { pieces: [...progress, `\n${colour(32, 'Done.')}\n`], pace: 150 },
  'npm test': {
    pieces: ['> test\n\n', `${colour(32, '✓')} rounds up\n`, `${colour(31, '✗')} rounds down\n`],
    pace: 400,
    code: 1,
  },
};

// A pretend box runs nothing. It knows these few, and what else a person would try first.
export const madeUpCommand = (command: string, folder: string, now: number): MadeUpCommand => {
  const text = command.trim();
  const found = Object.hasOwn(known, text) ? known[text] : undefined;
  if (found !== undefined) return found;
  const [name = '', ...words] = text.split(/\s+/u);
  if (name === 'echo') return { pieces: [`${words.join(' ')}\n`] };
  if (name === 'pwd') return { pieces: [`${folder}\n`] };
  if (name === 'date') return { pieces: [`${new Date(now).toUTCString()}\n`] };
  if (name === 'seq') return { pieces: [linesTo(Number(words[0] ?? 0))] };
  if (name === 'sleep') return { pieces: [''], pace: Number(words[0] ?? 0) * 1000 };
  return { pieces: [`sh: ${name}: this pretend box does not know that command\n`], code: 127 };
};
