// As much of a page as `stayPut` touches: things of some height below each other, in a box that
// shows 100 of them and counts from its end.
export class Thing {
  height: number;
  isConnected = true;
  readonly all: Thing[];
  readonly box: { scrollTop: number };
  constructor(height: number, all: Thing[], box: { scrollTop: number }) {
    this.height = height;
    this.all = all;
    this.box = box;
  }
  getBoundingClientRect(): { top: number; bottom: number } {
    const below = this.all
      .slice(this.all.indexOf(this) + 1)
      .reduce((sum, { height }) => sum + height, 0);
    const bottom = 100 - below - this.box.scrollTop;
    return { top: bottom - this.height, bottom };
  }
  contains(other: unknown): boolean {
    return other === this;
  }
}
