// What a command of the operator finds around it: all that the person has, but nothing of Flux's own.
// It has no real terminal, so programs are told to use colours all the same.
export const shellEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(Object.entries(env).filter(([name]) => !/^flux/iu.test(name))),
  FORCE_COLOR: '1',
});
