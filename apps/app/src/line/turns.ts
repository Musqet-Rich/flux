// In what order the boxes are called. Whoever was called goes to the back, and so does a box that is
// heard of for the first time. Only one at which work could go goes to the front. So each box that is
// known now is called before any that is named later, whatever the others do with their calls.
type Turns = readonly string[];

const without = (turns: Turns, box: string): string[] => turns.filter((one) => one !== box);

const joined = (turns: Turns, boxes: readonly string[]): Turns => [
  ...new Set([...turns, ...boxes]),
];
const toBack = (turns: Turns, box: string): Turns => [...without(turns, box), box];
const toFront = (turns: Turns, box: string): Turns => [box, ...without(turns, box)];

const inOrder = <T extends { id: string }>(turns: Turns, boxes: readonly T[]): T[] => {
  const places = new Map(turns.map((id, at) => [id, at]));
  const place = ({ id }: T): number => places.get(id) ?? turns.length;
  return boxes.toSorted((a, b) => place(a) - place(b));
};

export const turns: {
  joined: typeof joined;
  toBack: typeof toBack;
  toFront: typeof toFront;
  inOrder: typeof inOrder;
} = { joined, toBack, toFront, inOrder };
