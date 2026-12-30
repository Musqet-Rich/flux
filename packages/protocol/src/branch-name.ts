const longest = 300;

// What git lets a branch be called (git-check-ref-format). The address of a repo is none, as it has
// a colon in it, so one that is pasted in the wrong field gets nowhere.
const isShaped = /^(?![-/.]|@$)(?!.*(?:\.\.|\/[/.]|@\{|\.lock(?:\/|$)|[/.]$))[^\p{Cc} ~^:?*[\\]+$/u;

const isName = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= longest && isShaped.test(value);

export const branchName: { isName: typeof isName } = { isName };
