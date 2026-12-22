// Addresses: #/b/3, #/b/3/card/7, a board's settings (#/b/3/settings, #/b/3/settings/fields) and the app's (#/settings,
// #/settings/tokens). Older ones still work: #/b/3/archive, #/archived, #/tokens.
// app.js listens for the change and shows the page.
export function parse() {
  const p = location.hash.replace(/^#\/?/, '').split('/');
  if (p[0] === 'settings') return { page: 'settings', section: p[1] };
  if (p[0] === 'archived') return { page: 'settings', section: 'archived-boards' };
  if (p[0] === 'tokens') return { page: 'settings', section: 'tokens' };
  if (p[0] === 'b' && /^\d+$/.test(p[1])) {
    const r = { page: 'board', board: Number(p[1]) };
    if (p[2] === 'card' && /^\d+$/.test(p[3])) r.card = Number(p[3]);
    if (p[2] === 'settings') Object.assign(r, { page: 'settings', section: p[3] });
    if (p[2] === 'archive') Object.assign(r, { page: 'settings', section: 'archived' });
    return r;
  }
  return { page: 'home' };
}

// Going to the address we're already at shows it again.
export const go = (hash) => { if (location.hash !== hash) location.hash = hash; else dispatchEvent(new Event('hashchange')); };
export const boardHash = (id) => `#/b/${id}`;
// A settings page: one of a board's, or (without a board) one of the app's; without a page, the list of them.
export const settingsHash = (boardId, page) => `${boardId ? boardHash(boardId) : '#'}/settings${page ? `/${page}` : ''}`;
