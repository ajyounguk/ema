// A board's fields, and carrying card values along when a select field's options change.
import { CoreError, invalid } from './rules.js';
import { checkActor, text, names, checkFieldDef, defaultShowOn, isSelect, nextColour } from './checks.js';

export function fieldsApi({ db, ts, q, tx, log, boardRow, boardOut, settingsChanged, item, reorder, renumber }) {
  const usedColours = (boardId, exceptId) => q.fields.all(boardId)
    .filter((f) => !f.retired_at && f.id !== exceptId && f.field_colour != null).map((f) => f.field_colour);

  // ---------- fields: select options ----------
  // Select values are stored as the option text, so changing an option list has to carry the cards along.
  const withField = (boardId, f) => db.prepare(`SELECT id, title, fields FROM card WHERE board_id = ? AND json_extract(fields, ?) IS NOT NULL`)
    .all(boardId, `$."${f.id}"`);
  // How many cards (archived ones included) hold each value of a select field.
  function optionUse(boardId, f) {
    const use = new Map();
    for (const c of withField(boardId, f)) {
      const v = JSON.parse(c.fields)[f.id];
      for (const x of Array.isArray(v) ? v : [v]) use.set(x, (use.get(x) ?? 0) + 1);
    }
    return use;
  }
  // The new option list and what happens to card values. `rename` maps old options to new ones: alone it renames in
  // place; with a new list each new value must be in it (so two options can be merged). An option that goes and is
  // still on cards needs `confirm`, and is then cleared from them.
  function planOptions(boardId, f, def, { renameOptions, confirm }) {
    const old = JSON.parse(f.options);
    const use = optionUse(boardId, f);
    const rename = new Map();
    if (renameOptions != null) {
      if (typeof renameOptions !== 'object' || Array.isArray(renameOptions)) throw invalid('renameOptions must be an object of old option → new option');
      for (const [from, to] of Object.entries(renameOptions)) {
        if (!old.includes(from) && !use.has(from)) throw invalid(`${f.name} has no option "${from}"`);
        const t = text(to, 'New option', { required: true, max: 60 });
        if (t !== from) rename.set(from, t);
      }
    }
    const options = def.options ? JSON.parse(def.options)
      : names([...new Set(old.map((o) => rename.get(o) ?? o))], 'Options');
    for (const [from, to] of rename) {
      if (options.includes(from)) throw invalid(`"${from}" is renamed, so it can't stay in the options`);
      if (!options.includes(to)) throw invalid(`"${to}" must be one of the new options`);
    }
    const gone = old.filter((o) => !options.includes(o) && !rename.has(o) && use.get(o));
    if (gone.length && confirm !== true) {
      const n = (o) => `${use.get(o)} card${use.get(o) === 1 ? '' : 's'}`;
      throw new CoreError('invalid', `${gone.map((o) => `"${o}" is on ${n(o)}`).join(', ')}: rename it (renameOptions) or send confirm: true to clear it from those cards`,
        { inUse: Object.fromEntries(gone.map((o) => [o, use.get(o)])) });
    }
    const map = new Map(rename);
    for (const o of gone) map.set(o, null);
    return { options: JSON.stringify(options), map };
  }
  // Rewrites the cards' values for a rename (or clears removed ones). Returns how many cards changed.
  function applyOptionMap(actor, boardId, f, map) {
    if (!map.size) return 0;
    const set = db.prepare('UPDATE card SET fields = ?, version = version + 1, updated_at = ? WHERE id = ?');
    let n = 0;
    for (const c of withField(boardId, f)) {
      const fields = JSON.parse(c.fields);
      const v = fields[f.id];
      let next = Array.isArray(v) ? [...new Set(v.map((x) => (map.has(x) ? map.get(x) : x)).filter((x) => x != null))]
        : map.has(v) ? map.get(v) : v;
      if (Array.isArray(next) && !next.length) next = null;
      if (JSON.stringify(next) === JSON.stringify(v)) continue;
      if (next == null) delete fields[f.id]; else fields[f.id] = next;
      set.run(JSON.stringify(fields), ts(), c.id);
      log(actor, 'card.updated', { boardId, cardId: c.id, detail: { title: c.title, changed: [f.name], by: 'option change' } });
      n++;
    }
    return n;
  }

  return {
    addField(actor, boardId, input = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const def = checkFieldDef(input);
      const defs = q.fields.all(b.id);
      if (defs.some((f) => !f.retired_at && f.name.toLowerCase() === def.name.toLowerCase())) throw invalid(`there's already a field called ${def.name}`);
      tx(() => {
        const fieldColour = def.field_colour ?? (isSelect(def) ? nextColour(usedColours(b.id)) : null);
        const newId = Number(db.prepare(`INSERT INTO field (board_id, name, type, required, options, show_on, picture_size, colour_mode, field_colour, position)
          VALUES (@board, @name, @type, @required, @options, @show_on, @picture_size, @colour_mode, @field_colour, 0)`)
          .run({ board: b.id, required: 0, options: null, show_on: defaultShowOn(def, defs.filter((f) => !f.retired_at)), picture_size: null,
            colour_mode: 'none', ...def, field_colour: fieldColour }).lastInsertRowid);
        reorder('field', b.id, newId, input.position ?? defs.length);
        settingsChanged(actor, b.id, { change: 'field.added', name: def.name, type: def.type });
      })();
      return boardOut(b.id);
    },

    updateField(actor, boardId, fieldId, input = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const f = item('field', b.id, fieldId);
      const def = checkFieldDef(input, f);
      if (isSelect(f) && def.field_colour === undefined && f.field_colour == null) def.field_colour = nextColour(usedColours(b.id, f.id));
      let optionMap = null;
      if (f.type === 'select' || f.type === 'multiselect') {
        if (def.options !== undefined || input.renameOptions != null) {
          const plan = planOptions(b.id, f, def, input);
          def.options = plan.options;
          optionMap = plan.map;
        }
      } else if (input.renameOptions != null) {
        throw invalid('only select fields have options');
      }
      const name = def.name ?? f.name;
      const active = (input.retired === undefined ? !f.retired_at : !input.retired);
      if (active && q.fields.all(b.id).some((x) => x.id !== f.id && !x.retired_at && x.name.toLowerCase() === name.toLowerCase())) {
        throw invalid(`there's already a field called ${name}`);
      }
      tx(() => {
        const what = [];
        for (const [k, v] of Object.entries(def)) {
          if (v === f[k]) continue;
          db.prepare(`UPDATE field SET ${k} = ? WHERE id = ?`).run(v, f.id);
          const label = k === 'name' ? `renamed ${f.name} → ${v}` : {
            show_on: `shows on ${JSON.parse(def.show_on ?? '[]').join(', ') || 'no'} cards`, picture_size: `${v} picture`, colour_mode: 'colour', field_colour: 'colour' }[k] ?? k;
          if (!what.includes(label)) what.push(label);
        }
        if (input.position !== undefined) { reorder('field', b.id, f.id, input.position); what.push('moved'); }
        if (input.retired !== undefined && !!input.retired !== !!f.retired_at) {
          db.prepare('UPDATE field SET retired_at = ? WHERE id = ?').run(input.retired ? ts() : null, f.id);
          what.push(input.retired ? 'retired' : 'brought back');
        }
        const cards = optionMap ? applyOptionMap(actor, b.id, f, optionMap) : 0;
        if (cards && !what.includes('options')) what.push('options');
        const renamed = optionMap && [...optionMap].filter(([, to]) => to != null);
        const cleared = optionMap && [...optionMap].filter(([, to]) => to == null).map(([o]) => o);
        if (what.length) {
          settingsChanged(actor, b.id, {
            change: 'field.updated', name: f.name, what,
            ...(renamed?.length ? { renamed: Object.fromEntries(renamed) } : {}),
            ...(cleared?.length ? { cleared } : {}),
            ...(cards ? { cards } : {}),
          });
        }
      })();
      return boardOut(b.id);
    },

    // Only a retired field can be deleted, and only with confirm: its values go with it.
    deleteField(actor, boardId, fieldId, { confirm } = {}) {
      checkActor(actor);
      const b = boardRow(boardId);
      const f = item('field', b.id, fieldId);
      if (!f.retired_at) throw invalid('retire the field first; a retired field can be brought back, a deleted one cannot');
      if (confirm !== true) throw invalid(`deleting ${f.name} removes its value from every card: send confirm: true`);
      tx(() => {
        db.prepare(`UPDATE card SET fields = json_remove(fields, ?) WHERE board_id = ?`).run(`$."${f.id}"`, b.id);
        db.prepare('DELETE FROM field WHERE id = ?').run(f.id);
        renumber('field', b.id);
        settingsChanged(actor, b.id, { change: 'field.deleted', name: f.name });
      })();
      return boardOut(b.id);
    },
  };
}
