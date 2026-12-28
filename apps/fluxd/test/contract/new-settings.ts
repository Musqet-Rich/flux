// Where the installed program lists, in a text of its own, the settings that decide who signs in.
const listed =
  /the keys taken from the highest source only: ([^()]{1,2000}) and the policyHelper configuration/u;
// How its settings that name a command for that are called. Its file holds other names like that,
// and some run together with what is before them.
const command =
  /(?:Auth|Headers|Key|Credentials?|Token|[pP]olicy)(?:Helpers?|Refresh|Export|Command)(?![a-z])/gu;

// The settings in the program that are not among `known`. Undefined when the list is not where it
// was, so that nobody takes that for "nothing new".
export const newSettings = (program: string, known: readonly string[]): string[] | undefined => {
  const list = listed.exec(program)?.[1];
  if (list === undefined) return undefined;
  const names = new Set(known);
  const inList = [...list.matchAll(/\b[a-z]+[A-Z]\w*/gu)].map(([name]) => name);
  const called = [...program.matchAll(command)].map(({ 0: end, index }) => {
    const before = program.slice(Math.max(0, index - 40), index);
    return `${/[A-Za-z]*$/u.exec(before)?.[0] ?? ''}${end}`;
  });
  return [
    ...new Set([
      ...inList.filter((name) => !names.has(name)),
      ...called.filter((name) => !known.some((each) => name.endsWith(each))),
    ]),
  ];
};
