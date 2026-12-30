import type { Question, Who } from '../connection/seam.ts';
import type { Value } from '../connection/value-list.ts';
import { valuesNow } from './values-now.ts';

export interface Removal {
  member: string;
  name: string;
  // What is on the button.
  label: string;
}

export interface QuestionText {
  title: string;
  text: string;
  // The members that can be removed as an answer.
  removes: readonly Removal[];
  // The one that is asked about, if it can simply be kept.
  keeps?: string | undefined;
}

// A box that names somebody and then a hundred more is still one question at a time.
const mostNamed = 3;

const kinds = { full: 'computer', limited: 'limited computer', app: 'phone or browser' } as const;
const kindOf = ({ type }: Who): string => (type === undefined ? 'member' : kinds[type]);

const namedText = (
  { member, by: all }: Extract<Question, { is: 'named' }>,
  nameOf: (who: Who) => string,
): QuestionText => {
  const name = nameOf(member);
  const by = all.slice(0, mostNamed);
  const yes = { member: member.id, name, label: `Yes, I removed ${name}` };
  const ifYes = `If you did, ${name} is shut out of all your computers.`;
  const until = `Until you answer, Flux does not use ${name}, and gives work only to the computer that this app was paired with and those that you chose to keep.`;
  // Only its own word is left. There is nobody else to remove.
  if (by.length === 0) {
    const ifNo =
      'If you did not, run fluxd members on your computers: it shows who said so, and settles it there.';
    return {
      title: `${name} itself says that you removed it. Did you?`,
      text: `${ifYes} ${ifNo} ${until}`,
      removes: [yes],
    };
  }
  const who = by.map((one) => nameOf(one)).join(', ');
  const [says, whom] = by.length === 1 ? ['says', who] : ['say', 'one of them'];
  return {
    title: `${who} ${says} that you removed ${name}. Did you?`,
    text: `${ifYes} If you did not, somebody else may be using ${whom}. ${until}`,
    removes: [
      yes,
      ...by.map((one) => ({
        member: one.id,
        name: nameOf(one),
        label: `No, I do not trust ${nameOf(one)}: remove it`,
      })),
    ],
  };
};

// By its record, and beside it as on the page of the devices. That one is a setting, which also a box
// that was removed since may have written: alone it could swap two names, and have the honest box
// removed (3-security, 2.4).
const nameIn = (values: readonly Value[], { id, name }: Who): string => {
  const start = id.slice(0, 6);
  const given = valuesNow.boxName(values, id);
  if (given === undefined || given === name) return name ?? `No name (${start})`;
  if (name === undefined) return `No name (${start}, in Flux: ${given})`;
  return given === `${name} (${start})` ? given : `${name} (in Flux: ${given})`;
};

export const questionText = (question: Question, values: readonly Value[]): QuestionText => {
  const nameOf = (who: Who): string => nameIn(values, who);
  if (question.is === 'named') return namedText(question, nameOf);
  const { member, through, isLeft } = question;
  const name = nameOf(member);
  const place = through === undefined ? '' : `, added through ${nameOf(through)}`;
  const left = isLeft
    ? ' That one was removed, so your computers do not let this one in until you answer.'
    : '';
  return {
    title: `New member: ${name}`,
    text: `A ${kindOf(member)}${place}.${left} Keep: it can work with your sessions. Remove: it is shut out of all your computers. Keep it only if you added it yourself.`,
    removes: [{ member: member.id, name, label: 'Remove' }],
    keeps: member.id,
  };
};
