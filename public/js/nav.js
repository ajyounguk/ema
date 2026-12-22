// Addresses: #/b/3, #/b/3/card/7, #/b/3/settings, #/b/3/archive, #/archived, #/settings (app: account, tokens).
// app.js listens for the change and shows the page.
export function parse() {
  const p = location.hash.replace(/^#\/?/, '').split('/');
  if (p[0] === 'archived') return { page: 'archived' };
  if (p[0] === 'settings' || p[0] === 'tokens') return { page: 'app-settings' };
  if (p[0] === 'b' && /^\d+$/.test(p[1])) {
    const r = { page: 'board', board: Number(p[1]) };
    if (p[2] === 'card' && /^\d+$/.test(p[3])) r.card = Number(p[3]);
    if (p[2] === 'settings' || p[2] === 'archive') r.page = p[2];
    return r;
  }
  return { page: 'home' };
}

// Going to the address we're already at shows it again.
export const go = (hash) => { if (location.hash !== hash) location.hash = hash; else dispatchEvent(new Event('hashchange')); };
export const boardHash = (id) => `#/b/${id}`;
