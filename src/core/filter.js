// Finding cards by a field's value: turns one field's condition into SQL. What a condition can be depends on the type:
//   select, multiselect   an option, or a list of options (any of them)
//   number, date          a value, or { from, to } (either end alone will do; both are included)
//   text, longtext, link, image   part of the text, in any case
//   checkbox              true, or false (not ticked)
//   any type              null: the field is empty
import { invalid } from './rules.js';
import { fieldValue } from './checks.js';

export const contains = (s) => `%${String(s).replace(/[\\%_]/g, '\\$&')}%`; // for LIKE … ESCAPE '\'

// `p` names this condition's parameters. Returns { sql, params } for a query on `card`.
export function fieldFilter(f, want, p) {
  const bad = (why) => invalid(`filter on ${f.name}: ${why}`);
  const path = `'$."${Number(f.id)}"'`;
  const value = `json_extract(card.fields, ${path})`;
  if (want === null) return { sql: `${value} IS NULL`, params: {} };
  switch (f.type) {
    case 'select':
    case 'multiselect': {
      const options = JSON.parse(f.options);
      const list = Array.isArray(want) ? want : [want];
      if (!list.length) throw bad('give at least one option');
      for (const x of list) if (!options.includes(x)) throw bad(`"${x}" is not one of ${options.join(', ')}`);
      const any = `IN (SELECT value FROM json_each(@${p}))`;
      return {
        sql: f.type === 'select' ? `${value} ${any}` : `EXISTS (SELECT 1 FROM json_each(card.fields, ${path}) AS v WHERE v.value ${any})`,
        params: { [p]: JSON.stringify(list) },
      };
    }
    case 'number':
    case 'date': {
      const one = (v) => fieldValue(f, v) ?? (() => { throw bad('a value is missing (null finds the empty ones)'); })();
      if (typeof want !== 'object') return { sql: `${value} = @${p}`, params: { [p]: one(want) } };
      const ends = Object.keys(want);
      if (Array.isArray(want) || !ends.length || ends.some((k) => k !== 'from' && k !== 'to')) throw bad('give a value, or a range like {"from": …, "to": …}');
      return {
        sql: ends.map((k) => `${value} ${k === 'from' ? '>=' : '<='} @${p}_${k}`).join(' AND '),
        params: Object.fromEntries(ends.map((k) => [`${p}_${k}`, one(want[k])])),
      };
    }
    case 'checkbox':
      if (typeof want !== 'boolean') throw bad('must be true or false');
      return { sql: want ? `${value} = 1` : `${value} IS NOT 1`, params: {} };
    case 'checklist': throw bad('a checklist can only be looked for empty (null)');
    default:
      if (typeof want !== 'string' || !want.trim()) throw bad('must be some text to look for');
      return { sql: `${value} LIKE @${p} ESCAPE '\\'`, params: { [p]: contains(want.trim()) } };
  }
}
