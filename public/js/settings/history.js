// History: the last changes to the board's settings.
import { api, esc, when, actorHtml } from '../util.js';
import { panel } from './parts.js';

export async function renderHistory(main, { b }) {
  const changes = await api('GET', `boards/${b.id}/changes`);
  main.innerHTML = panel('Settings changes', 'The last 30 changes to this board’s settings, and who made them. Changes to a card are listed on the card.', `<ul class="items history">${changes.map((h) => `<li>
      <span class="when">${when(h.at)}</span> ${actorHtml(h.actor)} <span>${esc(describe(h.change))}</span>
      ${Object.entries(h.change.was ?? {}).map(([k, v]) => `<details><summary>Old ${esc(k)}</summary><pre>${esc(v)}</pre></details>`).join('')}</li>`).join('')}</ul>`);
}

function describe(c) {
  const what = (c.what || []).join(', ');
  switch (c.change) {
    case 'created': return 'created the board';
    case 'board.updated': return `changed ${(c.changed || []).join(', ')}`;
    case 'rollback': return `rolled back to earlier settings${c.kept?.length ? ` (kept ${c.kept.join(', ')})` : ''}`;
    default: {
      const [kind, verb] = String(c.change).split('.');
      return `${kind} ${c.name ?? ''}: ${verb}${what ? ` (${what})` : ''}${c.movedTo ? `, cards moved to ${c.movedTo}` : ''}`;
    }
  }
}
