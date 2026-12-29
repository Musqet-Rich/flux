import type { Question, Who } from '../connection/seam.ts';

export interface QuestionText {
  title: string;
  text: string;
  // The members that can be removed as an answer, by what is on the button.
  removes: readonly { member: string; label: string }[];
  // The one that is asked about, if it can simply be kept.
  keeps?: string | undefined;
}

// A box that names somebody and then a hundred more is still one question at a time.
const mostNamed = 3;

const kinds = { full: 'computer', limited: 'limited computer', app: 'phone or browser' } as const;
const kindOf = ({ type }: Who): string => (type === undefined ? 'member' : kinds[type]);
// Whoever gave itself no name that can be shown is called by its id.
const nameOf = ({ id, name }: Who): string => name ?? id;

export const questionText = (question: Question): QuestionText => {
  const { member } = question;
  const name = nameOf(member);
  const own = { member: member.id, label: name };
  if (question.is === 'named') {
    const by = question.by.slice(0, mostNamed);
    const who = by.map((one) => nameOf(one)).join(', ');
    const says = by.length === 1 ? 'says' : 'say';
    return {
      title: `Was ${name} removed?`,
      text: `${who} ${says} so. If you did not remove it, somebody else may be using ${who}. Remove the one that is out. Until then Flux does not use ${name}, and gives work only to the computer that this app was paired with and those that you chose to keep.`,
      removes: [own, ...by.map((one) => ({ member: one.id, label: nameOf(one) }))],
    };
  }
  const { through, isLeft } = question;
  const place = through === undefined ? '' : `, added through ${nameOf(through)}`;
  const left = isLeft ? ' That one was removed, so nobody serves this one until you answer.' : '';
  return {
    title: `New member: ${name}`,
    text: `A ${kindOf(member)}${place}.${left} Keep it only if you added it yourself.`,
    removes: [own],
    keeps: member.id,
  };
};
