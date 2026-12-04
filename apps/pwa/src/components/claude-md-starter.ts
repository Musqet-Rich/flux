// The starter `CLAUDE.md` the harness config editor offers when the file is empty (backlog B7):
// a few optional answers turned into a short document the operator then edits and saves. The
// wording lives here, in one place, so it can be changed without touching the form.

export type AnswerLength = '' | 'brief' | 'balanced' | 'thorough';
export type CommitHabit = '' | 'ask' | 'branch';

export interface StarterAnswers {
  // How the agent addresses the operator: a name, or empty for no line.
  name: string;
  length: AnswerLength;
  askFirst: boolean;
  conventions: string;
  commits: CommitHabit;
  other: string;
}

interface Choice<T extends string> {
  value: T;
  label: string;
  // The line it becomes in the document; empty for no line.
  line: string;
}

const lengths: readonly Choice<AnswerLength>[] = [
  { value: '', label: 'No preference', line: '' },
  {
    value: 'brief',
    label: 'Brief',
    line: 'Keep answers short: lead with the answer, skip the preamble and the recap.',
  },
  {
    value: 'balanced',
    label: 'Balanced',
    line: 'Answer in a few sentences; use a list when there is more than one point.',
  },
  {
    value: 'thorough',
    label: 'Thorough',
    line: 'Explain your reasoning and the trade-offs, not just the answer.',
  },
];

const commits: readonly Choice<CommitHabit>[] = [
  { value: '', label: 'No preference', line: '' },
  { value: 'ask', label: 'Only when I ask', line: 'Commit and push only when I ask.' },
  {
    value: 'branch',
    label: 'On a branch, then a PR',
    line: 'Commit in small steps on a branch and open a pull request; never merge it or push to main yourself.',
  },
];

const askFirstLine =
  'Ask before anything destructive or outward-facing: deleting files or data, force-pushing or rewriting history, publishing, or sending anything on my behalf.';

const blankAnswers = (): StarterAnswers => ({
  name: '',
  length: '',
  askFirst: true,
  conventions: '',
  commits: '',
  other: '',
});

// Missing and whitespace-only read the same: Claude gets no instructions from either.
const isBlank = (text: string): boolean => text.trim() === '';

const lineOf = <T extends string>(choices: readonly Choice<T>[], value: T): string =>
  choices.find((c) => c.value === value)?.line ?? '';

const section = (heading: string, body: string): string[] =>
  isBlank(body) ? [] : ['', `## ${heading}`, '', body.trim()];

// The document for a set of answers, or an empty string when nothing was answered, so there
// is nothing to insert.
const build = (answers: StarterAnswers): string => {
  const name = answers.name.trim();
  const rules = [
    name === '' ? '' : `Call me ${name}.`,
    lineOf(lengths, answers.length),
    answers.askFirst ? askFirstLine : '',
    lineOf(commits, answers.commits),
  ]
    .filter((line) => line !== '')
    .map((line) => `- ${line}`);
  const sections = [
    ...section('Languages and conventions', answers.conventions),
    ...section('Notes', answers.other),
  ];
  if (rules.length === 0 && sections.length === 0) return '';
  const intro = rules.length === 0 ? [] : ['', ...rules];
  return `${['# Working with me', ...intro, ...sections].join('\n')}\n`;
};

export const claudeMdStarter: {
  lengths: typeof lengths;
  commits: typeof commits;
  blankAnswers: typeof blankAnswers;
  isBlank: typeof isBlank;
  build: typeof build;
} = { lengths, commits, blankAnswers, isBlank, build };
