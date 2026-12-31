// What a message has the scripted agent do with the tools of Flux. Each order is a line, and what
// belongs to it stands below, two spaces further in. So the first message to a Director holds those
// to its Leads, and they hold those to their Builders:
//
//   Make the shop.
//   open: Shop
//     open: Colours, in https://repos.invalid/team/web
//       report: question, manager
//         Red or blue?
//     when woken:
//       report: question, operator
//         Red or blue?
export interface Order {
  does: 'open' | 'note' | 'tell' | 'report' | 'read' | 'settle' | 'publish' | 'when woken';
  // Whom or what.
  about: string;
  // What stands below it.
  text: string;
}

export interface Told {
  orders: readonly Order[];
  // The lines that are none.
  words: string;
  // Whether it brings reports of its team, and nobody's words.
  isWake: boolean;
}

const order =
  /^(?<does>open|note|tell|report|read|settle|publish|when woken):(?<about>.*(?:\n {2}.*)*)$/gmu;
const speaker = /^\[From (?<who>.*)\]$/mu;
const ours = 'The message for you now:';

const read = (text: string): Pick<Told, 'orders' | 'words'> => ({
  orders: [...text.matchAll(order)].map(({ groups = {} }) => {
    const [about = '', ...below] = (groups['about'] ?? '').split('\n');
    return {
      does: groups['does'] as Order['does'],
      about: about.trim(),
      text: below.map((line) => line.slice(2)).join('\n'),
    };
  }),
  words: text.replaceAll(order, '').trim(),
});

// Flux says in front of a message who speaks, and what else the agent has to know. Whoever speaks last
// is the one that it is about.
const told = (text: string): Told => {
  const parts = text.split(speaker);
  const who = parts.at(-2);
  const own = (parts.at(-1) ?? '').split(ours).at(-1) ?? '';
  return { ...read(own), isWake: who === 'Flux' && /^Report .*, from the /mu.test(own) };
};

// What it was told to do once it is woken, by the last of these messages that says so.
const whenWoken = (before: readonly string[]): Pick<Told, 'orders' | 'words'> => {
  const all = before.flatMap((text) => told(text).orders);
  return read(all.findLast(({ does }) => does === 'when woken')?.text ?? '');
};

export const scriptedOrders = { told, whenWoken };
