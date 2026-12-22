// Name & appearance: the board's name, purpose and card size.
import { $, api, esc } from '../util.js';
import { panel, field, saveForm } from './parts.js';

const SIZES = [['small', 'Small: compact, with a small picture beside the title'], ['medium', 'Medium: a bigger picture and wider stages'], ['large', 'Large: the picture across the top of the card']];

export function renderName(main, { b, reload }) {
  main.innerHTML = panel('Name &amp; appearance', 'What this board is called, and how big its cards are.', `<form class="form" id="board-form" data-save>
    ${field('Name', `<input class="input" name="name" value="${esc(b.name)}" maxlength="80" required>`)}
    ${field('Purpose <span class="help">(optional)</span>', `<input class="input" name="purpose" value="${esc(b.purpose)}" maxlength="500">`, 'One or two lines on what the board is for. Shown beside the board’s title.')}
    ${field('Card size', `<select class="select" name="cardSize">${SIZES.map(([v, t]) => `<option value="${v}"${b.cardSize === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`, 'You can still switch to the one-line List view on the board itself.')}
    <div class="actions"><button class="btn primary">Save</button></div></form>`);
  const form = $('form', main);
  saveForm(form, async (f) => {
    await api('PATCH', `boards/${b.id}`, { name: f.name.value, purpose: f.purpose.value, cardSize: f.cardSize.value });
  }, reload);
}
