// Archived cards: search, read and restore them, and archive a stage's old cards in one go.
import { $, api, esc, I, when, toast, fail, confirmDialog } from '../util.js';
import { openCard } from '../card.js';
import { panel } from './parts.js';

export async function renderArchivedCards(main, { b }) {
  const where = (c) => {
    const stage = b.stages.find((x) => x.id === c.stageId)?.name ?? '';
    const lane = b.lanes.length > 1 && b.lanes.find((x) => x.id === c.laneId)?.name;
    return lane ? `${stage} · ${lane}` : stage;
  };
  main.innerHTML = `${panel('Archived cards', 'Cards taken off the board but kept, with their comments. Click one to read it, or restore it to where it was.', `
      <label class="filter wide">${I.search}<input type="search" id="q" placeholder="Search title, description, external id" aria-label="Search archived cards"></label>
      <ul class="items arch" id="list"></ul>
      <button class="cellbtn more" id="more" hidden>Show more</button>`)}
    ${panel('Archive old cards', 'Clear out a stage in one go. Matching cards move to the list above.', `<form class="addrow" id="tidy">
      <label>Cards in <select class="select" name="stage">${b.stages.map((x) => `<option value="${x.id}"${x.done ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <label>unchanged for <input class="input" type="number" name="days" min="0" value="30" required> days</label>
      <button class="btn">Archive them</button></form>`)}`;

  let offset = 0;
  const list = $('#list', main), more = $('#more', main), q = $('#q', main);
  async function load(reset) {
    if (reset) { offset = 0; list.innerHTML = ''; }
    const page = await api('GET', `boards/${b.id}/cards?archived=1&limit=25&offset=${offset}${q.value ? `&text=${encodeURIComponent(q.value)}` : ''}`);
    offset += page.cards.length;
    list.insertAdjacentHTML('beforeend', page.cards.map((c) => `<li data-id="${c.id}"><span class="t">${esc(c.title)}</span>
      <span class="small muted">${esc(where(c))} · archived ${when(c.updatedAt)}</span>
      <button class="btn small" data-act="restore">Restore</button></li>`).join(''));
    if (!offset) list.innerHTML = `<li class="muted">${q.value ? 'Nothing archived matches that.' : 'Nothing archived yet.'}</li>`;
    more.hidden = offset >= page.total;
    more.textContent = `Show more (${page.total - offset} left)`;
  }
  let timer;
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(() => load(true).catch(fail), 200); };
  more.onclick = () => load(false).catch(fail);
  list.onclick = async (e) => {
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    if (e.target.closest('[data-act=restore]')) {
      try { await api('POST', `cards/${li.dataset.id}/restore`); toast('Restored to the board'); li.remove(); } catch (err) { fail(err); }
    } else if (e.target.closest('.t')) openCard(Number(li.dataset.id));
  };
  $('#tidy', main).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    const stage = b.stages.find((x) => x.id === Number(f.stage.value)), days = Number(f.days.value);
    if (!(await confirmDialog(`Archive old cards in ${stage.name}?`, `Every card in ${esc(stage.name)} unchanged for ${days} days moves to the archive.`, 'Archive them'))) return;
    try {
      const r = await api('POST', `boards/${b.id}/stages/${stage.id}/archive-older`, { days });
      toast(`${r.archived} card${r.archived === 1 ? '' : 's'} archived`);
      await load(true);
    } catch (err) { fail(err); }
  };
  await load(true);
}
