// Backup & history: download the board, and the last changes to its settings.
import { api, esc, when, actorHtml } from '../util.js';
import { panel, action } from './parts.js';

export async function renderBackup(main, { b }) {
  const changes = await api('GET', `boards/${b.id}/changes`);
  const download = (label, query) => `<a class="btn" href="api/boards/${b.id}/export${query}" download>${label}</a>`;
  main.innerHTML = `${panel('Download a copy', 'Ema has no undo, so download a copy before a big change. Copies are JSON files. Ema can’t import them yet.',
    `${action(download('Download board and cards', ''), 'Everything: the settings and every card, archived ones too, with comments. Pictures are saved as links, and the history isn’t included.')}
    ${action(download('Download settings only', '?cards=0'), 'All of this board’s settings except its password, without any cards.')}`)}
    ${panel('Settings changes', 'The last 30 changes to this board’s settings, and who made them. Changes to a card are listed on the card.', `<ul class="items history">${changes.map((h) => `<li>
      <span class="when">${when(h.at)}</span> ${actorHtml(h.actor)} <span>${esc(describe(h.change))}</span>
      ${Object.entries(h.change.was ?? {}).map(([k, v]) => `<details><summary>Old ${esc(k)}</summary><pre>${esc(v)}</pre></details>`).join('')}</li>`).join('')}</ul>`)}`;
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
