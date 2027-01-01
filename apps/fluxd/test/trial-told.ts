import { ofKind } from './entries-in.ts';
import { trialLeft } from './trial-left.ts';
import { covers, handoverIn, isGiven, isWake, type Tried, type Way } from './trial-ways.ts';

// What a manager was told is what the log says that it was given: each report that no manager had before
// stands in the text, and once. A wake has none that a Director before was given, as those wake nobody.
const shows = ({ entries, texts }: Tried, ways: readonly Way[]): string[] => {
  const all = ofKind(entries, 'report');
  const own = new Map(ofKind(entries, 'msg.user').map(({ body }) => [body.id, body.text]));
  const given = ways.filter((way) => isGiven(way));
  return all.flatMap(({ body: { id }, session }) => {
    const its = all.filter((one) => one.session === session).map((one) => one.body.id);
    const [first] = given.filter((way) => covers(way, its, id)).toSorted((a, b) => a.last - b.last);
    if (first === undefined) return [];
    const shown = `Report ${id}`;
    const telling = given.filter((way) => isWake(way) && own.get(way.id)?.includes(shown) === true);
    const late = telling.filter((way) => first.last < way.last);
    const twice = telling.filter(
      (way) => handoverIn(texts.get(way.id) ?? '')?.includes(shown) === true,
    );
    const isShown = texts.get(first.id)?.includes(shown) === true;
    return [
      isShown ? '' : `${first.id} names ${id} and does not show it`,
      ...late.map((way) => `wake ${way.id} tells of ${id}, which was given before`),
      ...twice.map((way) => `wake ${way.id} tells of ${id} twice`),
    ].filter((line) => line !== '');
  });
};

// What the text says that a manager gets is right, and so is how much it says still waits.
export const trialTold = (tried: Tried, ways: readonly Way[]): string[] => [
  ...shows(tried, ways),
  ...trialLeft(tried, ways),
];
