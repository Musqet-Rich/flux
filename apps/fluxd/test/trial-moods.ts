export interface TrialMoods {
  // Those that start their work again each time they are told that it is gone.
  readonly stubborn: Set<string>;
  // Those that no manager gives an order to for now.
  readonly leftAlone: Set<string>;
  // Work that lasts until all of them give in.
  readonly forGood: () => Promise<unknown>;
  readonly giveIn: () => void;
}

// How some of the agents of a trial behave for a while.
export const trialMoods = (): TrialMoods => {
  const [stubborn, leftAlone] = [new Set<string>(), new Set<string>()];
  let forGood = Promise.withResolvers<void>();
  return {
    stubborn,
    leftAlone,
    forGood: () => forGood.promise,
    giveIn: () => {
      stubborn.clear();
      leftAlone.clear();
      forGood.resolve();
      forGood = Promise.withResolvers();
    },
  };
};
