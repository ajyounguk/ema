// Shared helpers: API calls, escaping, icons, dates, a small Markdown renderer, dialogs and toasts.

// A call that finds the session gone (401) tells the app, which shows the login page.
export async function api(method, url, body) {
  return (await send(method, url, body !== undefined ? JSON.stringify(body) : undefined, 'application/json')).json().catch(() => ({}));
}
async function send(method, url, body, type) {
  const res = await fetch(`api/${url}`, { method, headers: body !== undefined ? { 'content-type': type } : {}, body });
  if (res.ok) return res;
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith('auth')) dispatchEvent(new Event('ema:logged-out'));
  throw Object.assign(new Error(data.message || `${res.status} ${res.statusText}`), { status: res.status, data });
}

// ---------- files ----------
// Saves what a call answers with, under the name it gives.
export async function download(url, body, name) {
  const res = await send('POST', url, JSON.stringify(body), 'application/json');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await res.blob());
  a.download = /filename="?([^";]+)/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export const upload = async (url, file) => (await send('POST', url, file, 'application/octet-stream')).json();
// Asks for a file; null if they change their mind.
export const pickFile = () => new Promise((resolve) => {
  const input = Object.assign(document.createElement('input'), { type: 'file' });
  input.onchange = () => resolve(input.files[0] ?? null);
  input.oncancel = () => resolve(null);
  input.click();
});
const count = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
export const inBackup = (b) => `${count(b.boards, 'board')}, ${count(b.cards, 'card')}`;

export const $ = (s, el = document) => el.querySelector(s);
// Choices kept in this browser.
export const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const svg = (d, size = 14) => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true">${d}</svg>`;
const st = 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';
export const I = {
  plus: svg(`<path d="M8 3v10M3 8h10" ${st}/>`),
  caret: svg(`<path d="M4 6l4 4 4-4" ${st}/>`),
  sort: svg(`<path d="M5 3v10M2.5 10.5 5 13l2.5-2.5M11 13V3M8.5 5.5 11 3l2.5 2.5" ${st}/>`),
  close: svg(`<path d="M4 4l8 8M12 4l-8 8" ${st}/>`, 16),
  search: svg(`<circle cx="7" cy="7" r="4.5" ${st}/><path d="M10.5 10.5 14 14" ${st}/>`),
  comment: svg(`<path d="M2 3h12v8H6l-3 3v-3H2z" ${st}/>`, 13),
  moon: svg(`<path d="M13 10A6 6 0 0 1 6 3a5.5 5.5 0 1 0 7 7z" ${st}/>`),
  link: svg(`<path d="M7 9l2-2M6 5l1-1a2.8 2.8 0 0 1 4 4l-1 1M10 11l-1 1a2.8 2.8 0 0 1-4-4l1-1" ${st}/>`, 12),
  up: svg(`<path d="M4 10l4-4 4 4" ${st}/>`),
  down: svg(`<path d="M4 6l4 4 4-4" ${st}/>`),
  trash: svg(`<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 9h5.6l.7-9" ${st}/>`),
  gear: svg(`<path d="M14.83 6.47L14.83 9.53L12.96 9.87L12.10 11.36L12.74 13.15L10.09 14.68L8.86 13.23L7.14 13.23L5.91 14.68L3.26 13.15L3.90 11.36L3.04 9.87L1.17 9.53L1.17 6.47L3.04 6.13L3.90 4.64L3.26 2.85L5.91 1.32L7.14 2.77L8.86 2.77L10.09 1.32L12.74 2.85L12.10 4.64L12.96 6.13Z" ${st}/><circle cx="8" cy="8" r="2.1" ${st}/>`, 16),
  sliders: svg(`<path d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7" ${st}/><circle cx="10.5" cy="4.5" r="1.5" ${st}/><circle cx="5.5" cy="11.5" r="1.5" ${st}/>`, 18),
  key: svg(`<circle cx="5.5" cy="10.5" r="3" ${st}/><path d="M7.7 8.3 13.5 2.5M11.5 4.5l1.5 1.5M10 6l1.2 1.2" ${st}/>`),
  box: svg(`<path d="M2.5 5.5h11v8h-11zM1.5 2.5h13v3h-13zM6.5 8h3" ${st}/>`),
  lock: svg(`<rect x="3.5" y="7" width="9" height="6.5" rx="1" ${st}/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" ${st}/>`, 13),
  user: svg(`<circle cx="8" cy="5.5" r="2.5" ${st}/><path d="M3 13.5c.8-2.4 2.7-3.5 5-3.5s4.2 1.1 5 3.5" ${st}/>`),
};

// The logo: the plaque (alone in the top bar), then the name in its own lettering (drawn, so it needs no font), in the text's colour.
export const mark = '<span class="mark" aria-hidden="true"></span>';
export const logo = `${mark}<svg class="wordmark" viewBox="-4 -6 414 122" role="img" aria-label="Ema" fill="none" stroke="currentColor" stroke-width="27" stroke-linecap="round" stroke-linejoin="round"><path d="M12 55H100A45 45 0 1 0 84 90M138 10V100M138 47A32 36 0 0 1 202 47V100M202 47A32 36 0 0 1 266 47V100M393 10V100M393 55A45 45 0 1 1 303 55A45 45 0 1 1 393 55"/></svg>`;

// Whether a mouse button or a finger is down. Redrawing what's under it would lose the click, or a card being dragged.
let down = false;
for (const [type, is] of [['pointerdown', true], ['pointerup', false], ['pointercancel', false]]) addEventListener(type, () => { down = is; }, true);
export const pointerDown = () => down;

// ---------- dates (shown dd/mm/yyyy, local time) ----------
const pad = (n) => String(n).padStart(2, '0');
export function when(iso) {
  const d = new Date(iso);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function day(ymd) { // a date field value: 2026-12-18 → 18/12/2026
  const [y, m, d] = ymd.split('-');
  return `${d}/${m}/${y}`;
}

// ---------- Markdown: paragraphs, lists, **bold**, *italic*, `code`, [links](https://…). Escaped first. ----------
export function md(src) {
  const inline = (s) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return String(src ?? '').trim().split(/\n{2,}/).map((block) => {
    const lines = block.split('\n');
    if (lines.every((l) => /^\s*[-*] /.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*] /, ''))}</li>`).join('')}</ul>`;
    return `<p>${lines.map(inline).join('<br>')}</p>`;
  }).join('');
}

// ---------- history lines ----------
export function actorHtml(a) {
  return a === 'ui' ? '<span class="actor">you</span>' : `<span class="actor token" title="MCP token">${esc(a)}</span>`;
}
const place = (p) => (p ? esc(p.lane ? `${p.stage} · ${p.lane}` : p.stage) : '');
export function historyText(a, { withTitle = false } = {}) {
  const d = a.detail || {};
  const t = withTitle && d.title ? ` <b>${esc(d.title)}</b>` : '';
  switch (a.action) {
    case 'card.created': return `created${t} in <b>${place({ stage: d.stage, lane: d.lane })}</b>`;
    case 'card.updated': return `changed${t} ${esc((d.changed || []).join(', '))}${d.by === 're-sent' ? ' (sent again by its MCP client)' : d.by ? ` (${esc(d.by)})` : ''}`;
    case 'card.moved': return `moved${t} <b>${place(d.from)} → ${place(d.to)}</b>`;
    case 'card.commented': return `commented${t ? ` on${t}` : ''}`;
    case 'card.archived': return `archived${t}${d.olderThanDays != null ? ` (older than ${d.olderThanDays} days)` : ''}`;
    case 'card.restored': return `restored${t}`;
    case 'card.deleted': return `deleted${t}`;
    case 'board.settings': return `changed the board settings: ${esc(String(d.change || '').replace('.', ' '))}${d.name ? ` ${esc(d.name)}` : ''}`;
    case 'board.password-set': return 'set the board password';
    case 'board.password-cleared': return 'removed the board password';
    default: return esc(a.action);
  }
}

// ---------- toasts ----------
// `action`: a button in the message, which stays longer for it; `run` is what it does.
let toastTimer;
export function toast(msg, { error = false, action = '', run } = {}) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = `toast${error ? ' error' : ''}`;
  el.textContent = msg;
  el.setAttribute('role', error ? 'alert' : 'status');
  if (action) {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: action });
    b.onclick = () => { el.remove(); run(); };
    el.append(b);
  }
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), action ? 10000 : error ? 6000 : 2500);
}
// Takes away a message whose button no longer applies.
export const dropAction = () => document.querySelector('.toast:has(button)')?.remove();
export const fail = (e) => toast(e.message || String(e), { error: true });

// ---------- dialogs ----------
// Resolves to the form's values (an object), or null when cancelled. `body` is extra HTML with named inputs.
export function dialog({ title, text = '', body = '', ok = 'OK', danger = false, cancel = 'Cancel' }) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.innerHTML = `<form method="dialog" class="form">
      <h3>${esc(title)}</h3>${text ? `<p>${text}</p>` : ''}${body}
      <div class="actions"><button type="button" class="btn" value="cancel">${esc(cancel)}</button>
      <button class="btn ${danger ? 'danger' : 'primary'}" value="ok">${esc(ok)}</button></div></form>`;
    document.body.append(dlg);
    const form = dlg.querySelector('form');
    let result = null;
    form.querySelector('[value=cancel]').onclick = () => dlg.close();
    form.onsubmit = (e) => {
      e.preventDefault();
      result = {};
      for (const el of form.elements) {
        if (!el.name || (el.type === 'radio' && !el.checked)) continue;
        result[el.name] = el.type === 'checkbox' ? el.checked : el.value;
      }
      dlg.close();
    };
    dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
    dlg.showModal();
    (form.querySelector('input, select, textarea') || form.querySelector('.primary, .danger'))?.focus();
  });
}
export const confirmDialog = (title, text, ok = 'Delete') => dialog({ title, text, ok, danger: true }).then(Boolean);
