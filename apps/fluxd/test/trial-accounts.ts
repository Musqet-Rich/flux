// The one that most of the team use together, or the one of their own that the others have.
type Account = 'shared' | 'own';

export interface TrialAccounts {
  // Each session that has an account of its own, as an agent of that kind looks after it by itself.
  readonly own: Set<string>;
  // These are used up for so long.
  readonly runOut: (time: number, which?: readonly Account[]) => void;
  // Whether that of this session is.
  readonly isOut: (session: string) => boolean;
  // When it is there again.
  readonly outUntil: (session: string) => number;
}

// The accounts of a trial, each of which can be used up until some time.
export const trialAccounts = (now: () => number): TrialAccounts => {
  const own = new Set<string>();
  const until = new Map<Account, number>();
  const outUntil = (session: string): number => until.get(own.has(session) ? 'own' : 'shared') ?? 0;
  return {
    own,
    outUntil,
    isOut: (session) => now() < outUntil(session),
    runOut: (time, which = ['shared', 'own']) => {
      for (const one of which) until.set(one, now() + time);
    },
  };
};
