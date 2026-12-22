// Live updates: the board on screen listens to the server, which gives its revision now and after every change.
// Nothing is open while the tab is hidden: a browser allows few connections to one place, and coming back catches up.
const RETRY_MS = 5000;
let on = null; // { boardId, tell }: the board being listened to
let source = null;
let timer;

// Listens to a board, or (null) to nothing. `tell(rev)` gets its revision; null when the server refused to say.
export function listen(boardId, tell) {
  if (on?.boardId === boardId && source) return;
  hangUp();
  on = boardId == null ? null : { boardId, tell };
  open();
}
function open() {
  clearTimeout(timer);
  if (!on || source || document.hidden) return;
  source = new EventSource(`api/boards/${on.boardId}/events`);
  source.onmessage = (e) => on.tell(Number(e.data));
  source.onerror = () => {
    if (source.readyState !== EventSource.CLOSED) return; // the connection dropped: the browser tries again by itself
    hangUp();
    timer = setTimeout(open, RETRY_MS);
    on.tell(null);
  };
}
function hangUp() {
  clearTimeout(timer);
  source?.close();
  source = null;
}
document.addEventListener('visibilitychange', () => { if (document.hidden) hangUp(); else open(); });
