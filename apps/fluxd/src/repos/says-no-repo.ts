// git 2.56 has the second for a `.git` file that names a repo which is gone. Before, it was the first.
const signs = /not a git repository|gitfile does not point to a valid repository/iu;

// Whether git says that there is no repo here.
export const saysNoRepo = (said: string): boolean => signs.test(said);
