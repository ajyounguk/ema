// The web layer's in-memory guards: slowing down password guessing, and which boards a session has unlocked.
// Nothing here is stored: a restart forgets the guesses and locks the boards again (the login itself survives).

export const UNLOCK_IDLE_MS = 30 * 60 * 1000; // an unlocked board locks again after 30 minutes unused
const WINDOW_MS = 15 * 60 * 1000; // wrong guesses are counted over 15 minutes
const MAX_TRIES = 5; // after this many, wait
const PAUSE_MS = 5 * 60 * 1000; // …this long
const DELAY_MS = 1000; // every wrong guess waits this long before the answer

export function createGuard({ now = () => Date.now(), delayMs = DELAY_MS } = {}) {
  const tries = new Map(); // key → { n, first, until }
  const unlocks = new Map(); // session id → Map(board id → last used)

  return {
    // Null if a guess may be made for this key now; otherwise the seconds to wait.
    blocked(key) {
      const t = tries.get(key);
      if (!t) return null;
      if (t.until && t.until > now()) return Math.ceil((t.until - now()) / 1000);
      if (now() - t.first > WINDOW_MS || (t.until && t.until <= now())) tries.delete(key);
      return null;
    },
    // A wrong guess: counts it, and resolves after the delay (so guessing is slow either way).
    async failed(key) {
      const t = tries.get(key) ?? { n: 0, first: now(), until: 0 };
      t.n++;
      if (t.n >= MAX_TRIES) t.until = now() + PAUSE_MS;
      tries.set(key, t);
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    },
    succeeded(key) { tries.delete(key); },

    unlock(sessionId, boardId) {
      if (!unlocks.has(sessionId)) unlocks.set(sessionId, new Map());
      unlocks.get(sessionId).set(Number(boardId), now());
    },
    // Whether the session has this board unlocked (and still in use); using it keeps it unlocked. `use: false` only looks:
    // for what a page does by itself.
    isUnlocked(sessionId, boardId, { use = true } = {}) {
      const m = unlocks.get(sessionId);
      const at = m?.get(Number(boardId));
      if (at == null) return false;
      if (now() - at > UNLOCK_IDLE_MS) { m.delete(Number(boardId)); return false; }
      if (use) m.set(Number(boardId), now());
      return true;
    },
    lock(sessionId, boardId) { unlocks.get(sessionId)?.delete(Number(boardId)); },
    // A board's password changed or went: every session's unlock of it ends.
    forgetBoard(boardId) { for (const m of unlocks.values()) m.delete(Number(boardId)); },
    endSession(sessionId) { unlocks.delete(sessionId); },
  };
}
