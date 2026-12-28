// Pairing cannot be opened: another one is, or this box is not a full one (3-security, 3.1).
export class PairingRefusedError extends Error {
  readonly why: 'already_open' | 'not_a_full_box';

  constructor(why: PairingRefusedError['why']) {
    super(
      why === 'already_open'
        ? 'pairing is already open at this box'
        : 'only a full box can add a member',
    );
    this.name = 'PairingRefusedError';
    this.why = why;
  }
}
