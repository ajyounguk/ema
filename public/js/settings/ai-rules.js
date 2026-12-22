// AI rules for this board: what only MCP clients use. The rules they're told to follow, the finished stages, and who has access.
import { $, api, esc, fail } from '../util.js';
import { settingsHash } from '../nav.js';
import { panel, field, saveForm } from './parts.js';
import { tokenRows } from './tokens.js';

export async function renderAiRules(main, { b, redraw }) {
  const tokens = (await api('GET', 'tokens')).filter((t) => !t.boards || t.boards.includes(b.id));
  main.innerHTML = `${panel(`AI rules for ${esc(b.name)}`, ['Only needed if an AI assistant or a script works on this board for you, over MCP. If not, leave this page as it is.',
    'Write down how it should use the board, as you would brief a person. It’s told to read these rules, and the board’s purpose, before it adds or changes cards.'], `<form class="form" id="rules-form" data-save>
      ${field('Rules', `<textarea class="textarea" name="rules" rows="7" placeholder="For example:&#10;- Add a card for each failed test, with a link to the run.&#10;- Check for an existing card first.&#10;- Never move a card to Done: I do that.">\n${esc(b.rules)}</textarea>`,
    'Rules are guidance. Ema doesn’t enforce them: what an assistant can do is set by its token.')}
      <div class="actions"><button class="btn primary">Save</button></div></form>`)}
    ${panel('Finished stages', 'Tick the stages where work ends, so an assistant can tell which cards are finished. It doesn’t change how the board looks.',
    `<div class="ticks">${b.stages.map((x) => `<label class="check"><input type="checkbox" value="${x.id}"${x.finished ? ' checked' : ''}> ${esc(x.name)}</label>`).join('')}</div>`)}
    ${panel('Who has access', 'The tokens that can reach this board. Read can look, Write can also change cards, and Settings can also change the board’s settings.',
    `<ul class="items tokens">${tokenRows(tokens) || '<li class="muted">None: no assistant or script can reach this board.</li>'}</ul>
      <div class="actions"><a class="btn" href="${settingsHash(null, 'tokens')}">Manage tokens</a></div>`)}`;
  saveForm($('#rules-form', main), (f) => api('PATCH', `boards/${b.id}`, { rules: f.rules.value }), redraw);
  // Saved at once, without redrawing: that would lose rules being written.
  $('.ticks', main).onchange = async (e) => {
    const box = e.target;
    try { await api('PATCH', `boards/${b.id}/stages/${box.value}`, { finished: box.checked }); } catch (err) { box.checked = !box.checked; fail(err); }
  };
}
