const sentences = {
  already_open: 'pairing is already open at this box',
  not_a_full_box: 'only a full box can add a member',
  closed: 'this box is stopping',
};

// Pairing cannot be opened: another one is, this box is not a full one, or it stops (3-security, 3.1).
export class PairingRefusedError extends Error {
  readonly why: keyof typeof sentences;

  constructor(why: PairingRefusedError['why']) {
    super(sentences[why]);
    this.name = 'PairingRefusedError';
    this.why = why;
  }
}
