// Live updates: every change to a board gives it a new revision, and whoever is watching the board is told. Kept in memory:
// after a restart every board starts from a higher number than before, so an open board sees it's out of date.
export function createLive({ now }) {
  let last = now().getTime();
  const first = last;
  const revs = new Map(); // board id → its revision, once it has changed
  const watchers = new Set(); // { boardId, tell }
  const due = new Set(); // boards that have changed since the watchers were last told

  // Tells them once the running call is over (so its changes are saved), and once however much it changed.
  function tellAll() {
    const boards = [...due];
    due.clear();
    for (const w of [...watchers]) if (boards.includes(w.boardId)) w.tell(revs.get(w.boardId));
  }
  return {
    rev: (boardId) => revs.get(boardId) ?? first,
    changed(boardId) {
      revs.set(boardId, ++last);
      if (!due.size) setImmediate(tellAll);
      due.add(boardId);
    },
    // Calls `tell(rev)` after each change to the board, until the function it returns is called.
    watch(boardId, tell) {
      const w = { boardId, tell };
      watchers.add(w);
      return () => { watchers.delete(w); };
    },
  };
}

export function liveApi({ live, boardRow }) {
  return {
    boardRev: (boardId) => live.rev(boardRow(boardId).id),
    watchBoard: (boardId, tell) => live.watch(boardRow(boardId).id, tell),
  };
}
