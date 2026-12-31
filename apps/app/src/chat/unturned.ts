// These show what follows them turned round.
const turning = /\p{Bidi_Control}/gu;

// The label of a link, without the marks that could make it read as another one.
export const unturned = (label: string): string => label.replaceAll(turning, '');
