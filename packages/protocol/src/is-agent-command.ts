// Whether an agent takes a message of the operator for a command of its own, such as `/compact`. It does so
// only at the very start, so nothing may stand in front of one. A path is none.
export const isAgentCommand = (text: string): boolean => /^\s*\/[\w:-]+(?:\s|$)/u.test(text);
