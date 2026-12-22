// Draws the README's sketches into docs/sketches/, each in light and dark (the README shows the one that matches the reader's
// theme), in Ema's colours. Usage: npm run sketches
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../docs/sketches/', import.meta.url));
const P = {
  light: { bg: '#f7f8fa', surface: '#fff', panel: '#eceef2', text: '#16181d', muted: '#5b6270', line: '#cfd4dc', c1: '#e5531a', c2: '#2f7de1', c3: '#8b5cf6', c4: '#0d9488', c5: '#d97706', accent: '#2563eb',
    wall: '#efe3d0', wallLine: '#d9c6a5', note: ['#ffe27a', '#ffc2d6', '#b9e0ff', '#c9efc0'], ink: '#3a3320', sky: '#cfe6fb', sea: '#5aa2d8', hill: '#6fae84', sun: '#ffc94d', sail: '#fff' },
  dark: { bg: '#0f1115', surface: '#1d2129', panel: '#191d24', text: '#e5e7eb', muted: '#a0a8b6', line: '#3b414d', c1: '#ff7a45', c2: '#5aa2ff', c3: '#a78bfa', c4: '#2dd4bf', c5: '#fbbf24', accent: '#6aa1ff',
    wall: '#2b2620', wallLine: '#4a4033', note: ['#e8c95a', '#e09ab4', '#8fbfe6', '#9fd094'], ink: '#221d10', sky: '#24405c', sea: '#2f6d9c', hill: '#3f7a57', sun: '#f0b93a', sail: '#e5e7eb' },
};
const F = `font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"`;
const t = (x, y, s, fill, size = 16, w = 400, extra = '') => `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="${w}" ${extra}>${s}</text>`;
const r = (x, y, w, h, fill, rx = 6, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${extra}/>`;
const doc = (w, h, alt, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${alt}" ${F}>${body}</svg>\n`;
// a name beside the drawing, with a line to the thing it names
const lead = (p, x1, y, x2, y2 = y) => `<path d="M${x1} ${y}${y2 === y ? '' : `H${(x1 + x2) / 2}V${y2}`}H${x2}" fill="none" stroke="${p.accent}" stroke-width="1.75"/><circle cx="${x2}" cy="${y2}" r="4" fill="${p.accent}"/>`;

const board = (p) => {
  const X = 172, W = 382, cw = 116, gap = 8, x0 = X + 11, cx = (i) => x0 + i * (cw + gap), cols = [['Ideas', p.c3], ['Booked', p.c2], ['Done', p.c4]];
  const card = (i, y, s, col) => r(cx(i) + 7, y, cw - 14, 34, p.surface, 5, `stroke="${p.line}"`) + r(cx(i) + 7, y, 4, 34, col, 2) + t(cx(i) + 18, y + 22, s, p.text, 14.5, 600);
  const lane = (y, name, col, h, cards) => t(x0, y + 15, name, col, 16.5, 750) + cols.map(([n, c], i) => r(cx(i), y + 32, cw, h, p.panel, 7, `stroke="${p.line}"`) + r(cx(i), y + 32, cw, 4, c, 2) + t(cx(i) + 10, y + 58, n, c, 15, 650)).join('') + cards.map(([i, n, s]) => card(i, y + 68 + n * 41, s, col)).join('');
  const word = (y, a, b) => t(4, y, a, p.text, 18, 700) + t(4, y + 18, b, p.muted, 14);
  return doc(560, 404, 'A board with its parts named: the board is the whole thing, a lane is a band across it, a stage is a column, and a card is one thing in it',
    r(X, 4, W, 396, p.bg, 10, `stroke="${p.line}" stroke-width="1.5"`) + t(x0, 34, 'Trip planning', p.text, 18, 700)
    + lane(64, 'Seaside week', p.c1, 122, [[0, 0, 'Boat trip'], [0, 1, 'Fish supper'], [1, 0, 'Cottage']])
    + lane(234, 'City weekend', p.c5, 122, [[0, 0, 'Food market'], [1, 0, 'Train'], [1, 1, 'Hotel'], [2, 0, 'Day off']])
    + word(34, 'Board', 'the whole wall') + lead(p, 126, 28, X)
    + word(79, 'Lane', 'a group of cards') + lead(p, 126, 73, x0 - 6)
    + word(123, 'Stage', 'a step on the way') + lead(p, 126, 117, x0)
    + word(195, 'Card', 'one thing to track') + lead(p, 126, 189, x0 + 7));
};

const card = (p) => {
  const X = 6, W = 316, L = 400, chip = r(26, 218, 74, 25, p.c3, 5, 'fill-opacity=".18"') + t(36, 236, 'Activity', p.c3, 15, 600);
  const word = (y, a, x2, y2 = y) => t(L, y + 6, a, p.text, 18, 700) + lead(p, L - 10, y, x2, y2);
  const tick = (y, s, on) => r(26, y, 17, 17, on ? p.accent : 'none', 4, `stroke="${on ? p.accent : p.muted}" stroke-width="1.5"`) + (on ? `<path d="M30 ${y + 9}l3.5 3.5 6-7" fill="none" stroke="${p.surface}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` : '') + t(52, y + 14, s, on ? p.muted : p.text, 15.5);
  return doc(560, 396, 'A card with its fields named: a picture, a title, a pick list, a date, a number and a checklist',
    r(X, 4, W, 388, p.surface, 10, `stroke="${p.line}" stroke-width="1.5"`) + r(X, 4, 6, 388, p.c1, 3)
    + `<clipPath id="c"><rect x="26" y="20" width="280" height="134" rx="7"/></clipPath><g clip-path="url(#c)">${r(26, 20, 280, 134, p.sky, 0)}<circle cx="252" cy="56" r="19" fill="${p.sun}"/><path d="M26 108Q86 52 150 100T306 88V154H26Z" fill="${p.hill}"/>${r(26, 112, 280, 42, p.sea, 0)}<path d="M136 122h56l-11 14h-35z" fill="${p.c1}"/><path d="M162 118V66l28 52z" fill="${p.sail}"/><path d="M157 118V78l-20 40z" fill="${p.sail}" opacity=".85"/></g>`
    + t(26, 194, 'Boat trip', p.text, 23, 700) + chip
    + t(26, 274, 'Date', p.muted, 15.5) + t(80, 274, '12 June', p.text, 15.5, 600) + t(26, 302, 'Cost', p.muted, 15.5) + t(80, 302, '45', p.text, 15.5, 600)
    + tick(320, 'Check the tides', 1) + tick(344, 'Book the boat', 1) + tick(368, 'Pack a picnic', 0)
    + word(87, 'Picture', 306) + word(187, 'Title', 134) + word(230, 'Pick list', 106) + word(269, 'Date', 146) + word(297, 'Number', 108) + word(352, 'Checklist', 172));
};

const mini = (p, x, y, w, h) => { const g = w * .05, c = (w - 4 * g) / 3, hs = [[.24, .24], [.24], [.24, .24, .18]]; return r(x, y, w, h, p.bg, 3) + hs.map((a, i) => { const X = x + g + i * (c + g); let Y = y + g + h * .1; return r(X, y + g, c, h * .05, [p.c3, p.c2, p.c4][i], 1.5) + a.map((q) => { const s = r(X, Y, c, h * q, p.surface, 2, `stroke="${p.line}"`); Y += h * (q + .05); return s; }).join(''); }).join(''); };
const runs = (p) => {
  const body = `fill="${p.panel}" stroke="${p.muted}" stroke-width="2"`, wire = `fill="none" stroke="${p.accent}" stroke-width="2" stroke-dasharray="5 5"`;
  return doc(560, 326, 'One computer runs Ema and keeps your boards in one file. A laptop, a tablet and a phone on the same network open it in a browser',
    r(3, 3, 554, 320, 'none', 14, `stroke="${p.line}" stroke-width="1.75" stroke-dasharray="7 6"`) + t(20, 30, 'Your network', p.muted, 15.5, 600)
    + `<path d="M218 130H290M290 82V252M290 82H352M290 166H378M290 252H392" ${wire}/>`
    + `<rect x="34" y="62" width="184" height="126" rx="9" ${body}/>${mini(p, 43, 71, 166, 108)}<path d="M112 188h28l5 18h-38z" ${body}/><path d="M90 207h72" stroke="${p.muted}" stroke-width="3" stroke-linecap="round"/>`
    + t(126, 236, 'One computer runs Ema', p.text, 17, 700, 'text-anchor="middle"')
    + `<g transform="translate(36 257)"><path d="M0 7v26c0 9 34 9 34 0V7" ${body}/><ellipse cx="17" cy="7" rx="17" ry="6" ${body}/></g>` + t(82, 275, 'and keeps your boards', p.muted, 15.5) + t(82, 295, 'in one file', p.muted, 15.5)
    + `<rect x="352" y="48" width="100" height="66" rx="6" ${body}/>${mini(p, 358, 54, 88, 54)}<path d="M340 116h124l-7 9H347z" ${body}/>`
    + `<rect x="378" y="138" width="48" height="62" rx="6" ${body}/>${mini(p, 383, 144, 38, 50)}`
    + `<rect x="392" y="220" width="30" height="58" rx="6" ${body}/>${mini(p, 396, 227, 22, 44)}`
    + t(474, 90, 'Laptop', p.text, 16.5, 600) + t(474, 175, 'Tablet', p.text, 16.5, 600) + t(474, 255, 'Phone', p.text, 16.5, 600)
    + t(404, 307, 'open it in a web browser', p.muted, 15.5, 400, 'text-anchor="middle"'));
};

const ai = (p) => {
  const body = `fill="${p.panel}" stroke="${p.muted}" stroke-width="2"`, wire = `fill="none" stroke="${p.accent}" stroke-width="2" stroke-dasharray="5 5"`;
  const spark = (x, y, k) => `<path transform="translate(${x} ${y}) scale(${k})" d="M0-8Q1.5-1.5 8 0 1.5 1.5 0 8-1.5 1.5-8 0-1.5-1.5 0-8Z" fill="${p.c5}"/>`;
  const cols = [p.c3, p.c2, p.c4].map((c, i) => r(339 + i * 70, 56, 64, 4, c, 2)).join('');
  const blank = (i, n) => r(339 + i * 70, 66 + n * 36, 64, 29, p.surface, 4, `stroke="${p.line}"`);
  return doc(560, 322, 'You ask an AI assistant for ideas. It adds a card to a board in Ema, and you see the card in your web browser and decide what happens next',
    t(6, 26, 'Your AI assistant', p.text, 17, 700) + t(328, 26, 'Ema', p.text, 17, 700)
    + r(4, 40, 206, 158, p.bg, 10, `stroke="${p.muted}" stroke-width="2"`)
    + r(48, 54, 150, 50, p.accent, 10, 'fill-opacity=".2"') + t(60, 75, 'Any ideas for a', p.text, 15) + t(60, 94, 'rainy day?', p.text, 15)
    + r(16, 120, 158, 62, p.panel, 10, `stroke="${p.line}"`) + spark(34, 140, 1) + t(50, 145, 'Yes! I’ve added', p.text, 15) + t(50, 165, 'the museum.', p.text, 15)
    + `<rect x="328" y="40" width="226" height="146" rx="9" ${body}/>` + r(334, 46, 214, 134, p.bg, 4) + cols
    + blank(0, 0) + blank(1, 0) + blank(1, 1) + blank(2, 0)
    + r(339, 102, 64, 29, p.surface, 4, `stroke="${p.c5}" stroke-width="2.5"`) + t(371, 121, 'Museum', p.text, 13.5, 650, 'text-anchor="middle"') + spark(403, 102, 1.1)
    + `<path d="M424 186h34l5 14h-44z" ${body}/>`
    + `<path d="M212 117H320" ${wire}/><path d="M312 109l10 8-10 8" fill="none" stroke="${p.accent}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`
    + t(267, 104, 'adds a card', p.text, 15.5, 600, 'text-anchor="middle"') + t(267, 140, 'over MCP', p.muted, 14.5, 400, 'text-anchor="middle"')
    + `<path d="M441 202V228" ${wire}/><rect x="391" y="230" width="100" height="66" rx="6" ${body}/>${mini(p, 397, 236, 88, 54)}<path d="M379 298h124l-7 9H386z" ${body}/>`
    + r(401.4, 261.5, 23.5, 13, 'none', 2, `stroke="${p.c5}" stroke-width="2.5"`)
    + t(362, 262, 'You see it in your web browser,', p.text, 17, 700, 'text-anchor="end"') + t(362, 284, 'and decide what happens next', p.muted, 15.5, 400, 'text-anchor="end"'));
};

const wall = (p) => {
  const hand = `font-family="'Segoe Print', 'Bradley Hand', 'Marker Felt', 'Comic Sans MS', cursive"`;
  const note = (x, y, k, rot, a, b, done) => `<g transform="rotate(${rot} ${x + 57} ${y + 38})">${r(x + 2, y + 4, 114, 76, '#000', 2, 'opacity=".16"')}${r(x, y, 114, 76, p.note[k], 2)}${[a, b].map((s, i) => s ? t(x + 57, y + (b ? 33 : 44) + i * 22, s, p.ink, 16, 600, `text-anchor="middle" ${hand}`) : '').join('')}${done ? `<path d="M${x + 90} ${y + 62}l5 6 11-14" fill="none" stroke="#15803d" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>` : ''}</g>`;
  const ghost = (x, y, rot, a, b) => `<g transform="rotate(${rot} ${x + 57} ${y + 38})" opacity=".6">${r(x, y, 114, 76, p.muted, 2, `fill-opacity=".22" stroke="${p.muted}" stroke-width="2" stroke-dasharray="6 5"`)}${[a, b].map((s, i) => t(x + 57, y + 33 + i * 22, s, p.text, 16, 600, `text-anchor="middle" ${hand}`)).join('')}</g>`; // where a note is going
  const head = (x, s) => t(x, 36, s, p.text, 20, 700, `text-anchor="middle" ${hand}`);
  return doc(560, 236, 'Sticky notes on a wall under three headings: To do, Doing and Done. One is on its way from Doing to Done',
    r(2, 2, 556, 232, p.wall, 12, `stroke="${p.wallLine}" stroke-width="2"`) + [188, 372].map((x) => `<path d="M${x} 18V218" stroke="${p.wallLine}" stroke-width="2"/>`).join('')
    + head(95, 'To do') + head(280, 'Doing') + head(465, 'Done')
    + note(22, 54, 0, -3, 'Fix the', 'tap') + note(60, 142, 1, 2, 'Book the', 'dentist') + note(408, 54, 3, 2, 'Car', 'service', 1)
    + note(222, 74, 2, -2, 'Paint the', 'shed') + ghost(412, 144, 2, 'Paint the', 'shed') + `<path d="M312 160Q340 200 398 187" fill="none" stroke="${p.text}" stroke-width="2.5" stroke-dasharray="6 6" stroke-linecap="round"/><path d="M387 178l13 8-10 12" fill="none" stroke="${p.text}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`);
};
fs.mkdirSync(OUT, { recursive: true });
for (const [name, draw] of Object.entries({ wall, board, card, runs, ai })) {
  for (const theme of ['light', 'dark']) fs.writeFileSync(`${OUT}${name}-${theme}.svg`, draw(P[theme]));
}
