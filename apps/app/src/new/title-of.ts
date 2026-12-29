// Where a sentence ends: not after a number, or a letter with a stop as in "e.g.", and not if what
// follows goes on with a small letter or a number, as in "No. 5".
const sentencesOf = /^.{1,79}(?:[!?]|(?<!(?:^|[ (])(?:\d+|(?:\p{L}\.)*\p{L}))\.)(?= [^\p{Ll}\d])/u;

// The title of a session that begins with this message: its first line if that is short enough,
// else as many whole sentences as fit, else what fits of it, cut between two words. At most 80
// letters. The patterns count letters, so none is cut in two.
export const titleOf = (text: string): string => {
  const [first = ''] = text.trim().split(/[\r\n]/u);
  const line = first.trim().replaceAll(/\s+/gu, ' ');
  const [sentences = ''] = sentencesOf.exec(line) ?? [];
  // "Hi." says nothing, so it takes three words.
  const enough = sentences.split(' ').length > 2 ? sentences : undefined;
  const whole = /^.{0,80}$/u.test(line) ? line : enough;
  // Without the full stop, but with all of "...".
  if (whole !== undefined) return whole.replace(/(?<!\.)\.$/u, '');
  const [part = ''] = /^.{1,79}(?= )/u.exec(line) ?? /^.{1,79}/u.exec(line) ?? [];
  return `${part.replace(/[\s,;:.-]+$/u, '')}…`;
};
