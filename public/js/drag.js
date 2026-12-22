// Drag and drop on the board (mouse; on a phone, move a card from its panel). `reload` redraws the board after a drop.
import { api, fail } from './util.js';

export function wireDrag(board, reload) {
  let dragged = null;
  const line = document.createElement('div');
  line.className = 'dropline';
  const slot = (cell, y) => {
    const cards = [...cell.querySelectorAll('.card:not(.dragging)')].filter((c) => !c.hidden);
    const i = cards.findIndex((c) => { const r = c.getBoundingClientRect(); return y < r.top + r.height / 2; });
    return { cards, index: i === -1 ? cards.length : i };
  };
  board.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.card');
    if (!card) return;
    dragged = card;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', card.dataset.id);
    requestAnimationFrame(() => card.classList.add('dragging'));
  });
  board.addEventListener('dragend', () => {
    dragged?.classList.remove('dragging');
    dragged = null;
    line.remove();
    board.querySelectorAll('.cell.drop').forEach((c) => c.classList.remove('drop'));
  });
  board.addEventListener('dragover', (e) => {
    const cell = e.target.closest('.cell');
    if (!dragged || !cell) return;
    e.preventDefault();
    board.querySelectorAll('.cell.drop').forEach((c) => c !== cell && c.classList.remove('drop'));
    cell.classList.add('drop');
    const { cards, index } = slot(cell, e.clientY);
    if (cards[index]) cell.insertBefore(line, cards[index]);
    else cell.insertBefore(line, cell.querySelector('.cellbtn') ?? null);
  });
  board.addEventListener('drop', async (e) => {
    const cell = e.target.closest('.cell');
    if (!dragged || !cell) return;
    e.preventDefault();
    const { index } = slot(cell, e.clientY);
    const id = dragged.dataset.id;
    const version = Number(dragged.dataset.version);
    line.remove();
    try {
      await api('POST', `cards/${id}/move`, { stage: Number(cell.dataset.stage), lane: Number(cell.dataset.lane), index, version });
    } catch (err) {
      fail(err.status === 409 ? new Error('That card changed since the board loaded: reloaded it') : err);
    }
    reload();
  });
}
