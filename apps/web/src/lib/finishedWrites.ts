/** The wait before the device is asked again to take out what is left, which doubles up to the longest. */
const FIRST_WAIT_MS = 1000;
const LONGEST_WAIT_MS = 60_000;

const lockPrefix = (outbox: string) => `${outbox}:finished:`;
/** What is left of this page's own, by outbox, for a browser without Web Locks. */
const ownLeft = new Map<string, ReadonlyMap<string, unknown>>();

async function heldLocks() {
  try {
    return (await navigator.locks.query()).held ?? [];
  } catch {
    // A browser without them, or an address that is not secure.
    return [];
  }
}

/**
 * The writes in an outbox that its page is done with, but could not take out. They are not unsent,
 * unless that page closes: the next one cannot tell, and sends them again.
 */
export async function finishedWrites(outbox: string): Promise<ReadonlySet<string>> {
  const prefix = lockPrefix(outbox);
  const told = (await heldLocks()).flatMap(({ name }) =>
    name?.startsWith(prefix) ? [name.slice(prefix.length)] : [],
  );
  return new Set([...told, ...(ownLeft.get(outbox)?.keys() ?? [])]);
}

type Trouble = 'removing' | 'storing';

interface Device {
  /** Takes a write out of the outbox. */
  remove: (id: string) => Promise<void>;
  /** Stores queued writes as they are now. Not those that have left the queue. */
  store: (ids: ReadonlySet<string>) => Promise<void>;
  /** Whether the account is signing out, so that nothing is stored and what fails is no trouble. */
  isLeaving: () => boolean;
  /** Settles once the account is not signing out, nor being counted for that. */
  untilStays: () => Promise<void>;
}

/**
 * Takes the writes that are done out of the outbox, each only after those before it. A device whose
 * storage fails may keep one, which the next page then sends again. Were a newer one to leave before
 * it, the older would undo that on the server. While both stay, they are sent in order, and the newer
 * one stands. So whatever takes a write out of the outbox, or a part out of one, goes through here.
 *
 * What is left is tried again with each later write, and by a timer. So is storing a queued write that
 * has changed: its older version can have what the server took of it, or show what was undone.
 */
export class FinishedWrites {
  /** In the order they were done. Each with what tells the other tabs that it is gone, once told. */
  private readonly left = new Map<string, (() => void) | null>();
  /**
   * Queued writes that the device has an older version of. Each with a mark of its own, since one can
   * change again while it is being stored.
   */
  private readonly outdated = new Map<string, symbol>();
  private last: Promise<unknown> = Promise.resolve();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private wait = FIRST_WAIT_MS;
  /** What the device last failed to do. */
  private readonly trouble = new Set<Trouble>();

  constructor(
    private readonly outbox: string,
    private readonly device: Device,
  ) {
    ownLeft.set(outbox, this.left);
  }

  /** Takes a write out that is done. One that the device keeps is tried again later. */
  async finish(id: string) {
    this.outdated.delete(id);
    // In its turn, so that it does not leave before one that is on its way out.
    this.last = this.last.then(() => {
      if (!this.left.has(id)) this.left.set(id, null);
    });
    await this.clear();
  }

  /** Takes a write out that is not done, or rejects and leaves it as it is. */
  async takeOut(id: string) {
    await this.inOrder(() => this.device.remove(id));
    this.outdated.delete(id);
  }

  /** Does what takes a write, or a part of one, out of the outbox. Rejects while an older one is left. */
  inOrder(work: () => Promise<void>): Promise<void> {
    const done = this.last.then(async () => {
      if (!(await this.removeLeft())) throw new Error('An older change is still in the outbox.');
      await work();
    });
    this.last = done.catch(() => {});
    return done;
  }

  /** Stores queued writes as they are now, or later if the device cannot. */
  async store(ids: Iterable<string>) {
    for (const id of ids) this.outdated.set(id, Symbol(id));
    await this.clear();
  }

  /** Notes that a queued write could not be stored, to do so later. */
  storeLater(id: string) {
    this.outdated.set(id, Symbol(id));
    this.tryLater();
  }

  /** Tries to take out what is left. Whether nothing is, so that newer writes may change. */
  clear(): Promise<boolean> {
    const cleared = this.last.then(() => this.removeLeft());
    this.last = cleared;
    return cleared;
  }

  /** Leaves them to another tab, which has the outbox now and has read them from it, or to nobody. */
  forget() {
    for (const release of this.left.values()) release?.();
    this.left.clear();
    this.outdated.clear();
    this.stop();
  }

  /** Says once that the device cannot store or remove something, until it can do that again. */
  noteTrouble(kind: Trouble, problem: string, error: unknown) {
    if (this.device.isLeaving()) return;
    if (this.trouble.size === 0) console.warn(problem, error);
    this.trouble.add(kind);
  }

  /**
   * Call it as a queued write is about to be stored, and what it returns once it is. If the write has
   * changed since, it is still to be stored again.
   */
  storing(id: string) {
    const mark = this.outdated.get(id);
    return () => {
      if (this.outdated.get(id) === mark) this.outdated.delete(id);
      this.trouble.delete('storing');
    };
  }

  private async removeLeft() {
    for (const id of this.left.keys()) {
      try {
        await this.device.remove(id);
      } catch (error) {
        // Forgotten meanwhile, as when a sign-out deleted the outbox.
        if (!this.left.has(id)) continue;
        this.noteTrouble('removing', 'The device could not remove a change that is done.', error);
        this.tellTabs();
        this.tryLater();
        return false;
      }
      this.left.get(id)?.();
      this.left.delete(id);
      this.trouble.delete('removing');
    }
    await this.storeOutdated();
    if (this.left.size === 0 && this.outdated.size === 0) this.stop();
    return true;
  }

  private async storeOutdated() {
    if (this.outdated.size === 0) return;
    const ids = new Set(this.outdated.keys());
    const stored = [...ids].map((id) => this.storing(id));
    try {
      if (!this.device.isLeaving()) await this.device.store(ids);
      // It can have begun to leave since, and the outbox then keeps what it has.
      if (this.device.isLeaving()) this.tryLater();
      else for (const note of stored) note();
    } catch (error) {
      this.noteTrouble('storing', 'The device could not store a change that waits.', error);
      this.tryLater();
    }
  }

  /** By a Web Lock for each, which the browser lets go of with this page. */
  private tellTabs() {
    for (const [id, told] of this.left) {
      if (told) continue;
      const over = new Promise<void>((resolve) => this.left.set(id, resolve));
      navigator.locks?.request(`${lockPrefix(this.outbox)}${id}`, () => over).catch(() => {});
    }
  }

  private tryLater() {
    if (this.timer !== undefined) return;
    const timer = setTimeout(async () => {
      await this.device.untilStays();
      // What it was for may be over, and another have begun.
      if (this.timer !== timer) return;
      this.timer = undefined;
      await this.clear();
    }, this.wait);
    this.timer = timer;
    this.wait = Math.min(this.wait * 2, LONGEST_WAIT_MS);
  }

  private stop() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.wait = FIRST_WAIT_MS;
  }
}
