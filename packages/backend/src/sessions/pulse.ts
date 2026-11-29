// The throttle behind `session.updated` (docs/specs/2026-11-29-see-a-card-s-full-session-feed.md, API and live updates):
// a session that works sends at most one event per interval, with one trailing event, so the open feed refetches
// at a steady pace and never misses the last change. Claude Code writes a message to its transcript file a moment after
// the SDK streams it, so a send also waits `settleMs` after the message that asked for it: sent at once, the refetch
// would read the file without that message, and a session that then waits (on a question) would send nothing more.

export class SessionPulse {
  private last = new Map<string, number>(); // session id → when it last sent
  private touched = new Map<string, number>(); // session id → when its last message came in
  private pending = new Map<string, { cardId: string; timer: ReturnType<typeof setTimeout> }>(); // session id → trailing send

  constructor(
    private send: (cardId: string, sessionId: string) => void,
    private intervalMs: number,
    private settleMs = 0,
  ) {}

  /** The session changed: send once the interval has passed since the last send, and the change has settled. */
  touch(cardId: string, sessionId: string): void {
    this.touched.set(sessionId, Date.now());
    this.schedule(cardId, sessionId);
  }

  /** Send at once, in place of any trailing send: a turn started or ended. */
  now(cardId: string, sessionId: string): void {
    this.cancel(sessionId);
    this.touched.delete(sessionId);
    this.fire(cardId, sessionId);
  }

  /** Drop the trailing sends of a card's sessions: the card is gone. */
  dropCard(cardId: string): void {
    for (const [sessionId, p] of this.pending) if (p.cardId === cardId) this.cancel(sessionId);
  }

  close(): void {
    for (const sessionId of [...this.pending.keys()]) this.cancel(sessionId);
  }

  private schedule(cardId: string, sessionId: string): void {
    if (this.pending.has(sessionId)) return;
    const now = Date.now();
    const since = now - (this.last.get(sessionId) ?? Number.NEGATIVE_INFINITY);
    const settled = now - (this.touched.get(sessionId) ?? Number.NEGATIVE_INFINITY);
    const wait = Math.max(this.intervalMs - since, this.settleMs - settled);
    if (wait <= 0) return this.fire(cardId, sessionId);
    const timer = setTimeout(() => {
      this.pending.delete(sessionId);
      this.fire(cardId, sessionId);
      // A message that came in while this send waited, too late to have settled, gets a send of its own.
      if (Date.now() - (this.touched.get(sessionId) ?? Number.NEGATIVE_INFINITY) < this.settleMs) {
        this.schedule(cardId, sessionId);
      }
    }, wait);
    timer.unref?.();
    this.pending.set(sessionId, { cardId, timer });
  }

  private cancel(sessionId: string): void {
    const p = this.pending.get(sessionId);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(sessionId);
  }

  private fire(cardId: string, sessionId: string): void {
    this.last.set(sessionId, Date.now());
    this.send(cardId, sessionId);
  }
}
