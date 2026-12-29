// Name & appearance: the board's name, purpose and card size.
import { $, api, esc } from '../util.js';
import { panel, field, saveForm, SIZE_NAMES } from './parts.js';

export function renderName(main, { b, reload }) {
  main.innerHTML = panel('Name &amp; appearance', 'What this board is called, and how much its cards show.', `<form class="form" id="board-form" data-save>
    ${field('Name', `<input class="input" name="name" value="${esc(b.name)}" maxlength="80" required>`)}
    ${field('Purpose <span class="help">(optional)</span>', `<input class="input" name="purpose" value="${esc(b.purpose)}" maxlength="500">`, 'One or two lines on what the board is for. Shown beside the board’s title.')}
    ${field('Card size', `<select class="select" name="cardSize">${Object.entries(SIZE_NAMES).map(([v, t]) => `<option value="${v}"${b.cardSize === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`, 'For every stage without a size of its own (<b>Stages</b>). Choose what each size shows in <b>Card fields</b>.')}
    <div class="actions"><button class="btn primary">Save</button></div></form>`);
  const form = $('form', main);
  saveForm(form, async (f) => {
    await api('PATCH', `boards/${b.id}`, { name: f.name.value, purpose: f.purpose.value, cardSize: f.cardSize.value });
  }, reload);
}
