// Seeds a demo database with example boards and cards. Everything is made up: titles, services, hosts and findings.
// Skips a database that already has boards. Usage: node scripts/demo-seed.js <data dir>  (npm run demo does this)
// Demo login: demo / demo-password. The made-up "Presents" board has the password "sleigh".
import path from 'node:path';
import { openDb, closeDb } from '../src/db.js';
import { createCore } from '../src/core.js';

const dir = process.argv[2] || 'demo-data';
const db = openDb(path.join(dir, 'ema.db'));
const core = createCore({ db });
const A = 'demo-seed';

if (core.listBoards(A).length || core.listBoards(A, { archived: true }).length) {
  console.log(`demo-seed: ${dir} already has boards, leaving it alone`);
  closeDb(db);
  process.exit(0);
}

// ---------- Films & TV ----------
const films = core.createBoard(A, {
  name: 'Films & TV to watch',
  purpose: 'Films and series we might watch. Suggestions come in from chats; we move them along as we watch.',
  rules: 'One card per title, as released (no year in the title: use the Year field). Say why in one line. '
    + "Don't add anything already in Watched or Not for us. A series is one card, not one per season.",
  stages: ['Suggested', 'Want to watch', 'Watching', { name: 'Watched', done: true }, { name: 'Not for us', done: true }],
  stageLabel: 'Watch status',
  fields: [
    { name: 'Kind', type: 'select', options: ['Film', 'TV'], onFace: true, required: true, colourMode: 'option' },
    { name: 'Poster', type: 'image', onFace: true },
    { name: 'Year', type: 'number', onFace: true },
    { name: 'Where', type: 'text', onFace: true },
    { name: 'Rating', type: 'number', onFace: true },
    { name: 'Synopsis', type: 'longtext', onFace: true },
    { name: 'Recommended by', type: 'text' },
    { name: 'Why', type: 'text' },
    { name: 'Verdict', type: 'text' },
  ],
});
const film = (stage, title, f, extra = {}) => core.createCard(A, films.id, { title, stage, index: 999, fields: f, ...extra });
film('Suggested', 'Salt Road', { Kind: 'Film', Year: 2024, Where: 'Flicker+', 'Recommended by': 'Claude', Why: 'Slow-burn road film, two strangers and a broken-down van',
  Synopsis: 'A retired surveyor and a runaway teenager share a broken-down van across the salt flats, each hiding why they *cannot* go home. Somewhere past the last petrol station, the road starts asking questions.' });
film('Suggested', 'Kestrel Point', { Kind: 'TV', Year: 2023, Where: 'NorthTV', 'Recommended by': 'Claude', Why: 'Coastal mystery, 2 series of 6',
  Synopsis: 'When a lighthouse keeper vanishes, a detective sergeant returns to the island she left at sixteen.' });
film('Suggested', 'The Glass Orchard', { Kind: 'Film', Year: 2022, Where: 'Rent £3.49', 'Recommended by': 'Sam' });
film('Want to watch', 'Northern Static', { Kind: 'TV', Year: 2025, Where: 'NorthTV', 'Recommended by': 'A podcast' });
film('Want to watch', 'Paper Moons', { Kind: 'Film', Year: 2021, Where: 'Flicker+', Why: 'Animated, 88 minutes',
  Synopsis: 'A paper-folding girl builds a moon out of old letters, and it **floats**. Hand-drawn animation about grief, glue and getting the corners right.' });
film('Want to watch', 'A Year of Small Weather', { Kind: 'Film', Year: 2023, Where: 'Cinema' }, { description: 'Back in cinemas for **one week** in January.' });
film('Want to watch', 'Low Tide Club', { Kind: 'TV', Year: 2024, Where: 'Flicker+', Why: 'Light comedy, 20-minute episodes' });
film('Watching', 'The Cartographer', { Kind: 'TV', Year: 2024, Where: 'NorthTV' });
film('Watched', 'Midnight at the Lido', { Kind: 'Film', Year: 2023, Where: 'Flicker+' });
film('Watched', 'Harbour Lights', { Kind: 'Film', Year: 2019, Where: 'Flicker+', Rating: 5, Verdict: 'Lovely. Would watch again.' });
film('Watched', 'Brass & Bone', { Kind: 'TV', Year: 2020, Where: 'NorthTV', Rating: 4, Verdict: 'Strong first series, the second sags.' });
film('Watched', 'The Quiet Engineers', { Kind: 'Film', Year: 2022, Where: 'Rent £2.99', Rating: 3 });
// enough watched titles to show "show 25 more"
const a = ['Amber', 'Silver', 'Hollow', 'Northern', 'Paper', 'Velvet', 'Iron', 'Winter', 'Copper', 'Distant'];
const n = ['Harbour', 'Orchard', 'Signal', 'Lantern', 'Meadow', 'Station', 'Garden', 'Engine'];
for (let i = 0; i < 26; i++) film('Watched', `The ${a[i % a.length]} ${n[(i * 3) % n.length]}`, { Kind: i % 3 ? 'Film' : 'TV', Year: 2010 + (i % 14), Rating: (i % 5) + 1 });
film('Not for us', 'Velvet Thunder', { Kind: 'Film', Year: 2019, Where: 'Flicker+', Rating: 1, Verdict: 'Too loud. Gave up after 40 minutes.' });

// ---------- Tasks ----------
const tasks = core.createBoard(A, {
  name: 'Tasks',
  purpose: 'Jobs around the house.',
  stages: ['To do', 'This week', 'Doing', { name: 'Done', done: true }],
  fields: [
    { name: 'Area', type: 'select', options: ['Inside', 'Garden', 'Car'], onFace: true, colourMode: 'option' },
    { name: 'Due', type: 'date', onFace: true },
    { name: 'Effort', type: 'select', options: ['S', 'M', 'L'], onFace: true, colourMode: 'option' },
    { name: 'Steps', type: 'checklist', onFace: true },
  ],
});
const task = (stage, title, f) => core.createCard(A, tasks.id, { title, stage, index: 999, fields: f });
task('To do', 'Clear the gutters', { Area: 'Garden', Effort: 'M' });
task('To do', 'Fix the dripping tap', { Area: 'Inside', Effort: 'S' });
task('This week', 'Book the car service', { Area: 'Car', Due: '2026-12-22', Effort: 'S' });
task('Doing', 'Paint the shed', { Area: 'Garden', Effort: 'L', Steps: [{ text: 'Buy wood stain', done: true }, { text: 'Sand the panels', done: true }, 'First coat', 'Second coat'] });
task('Done', 'Replace the smoke alarm battery', { Area: 'Inside', Effort: 'S' });

// ---------- Monitoring findings ----------
const fb = core.createBoard(A, {
  name: 'Monitoring findings',
  purpose: 'Things the monitoring jobs found that need a human look. One card per finding id; jobs update the card when they see it again.',
  rules: 'External id = the finding id. Re-send to update (bump Last seen and Times seen), never a second card. '
    + 'Warnings: something is wrong or about to be. Info: worth knowing. Recommendations: a change to consider.',
  stages: ['New', 'Looking at it', 'Waiting', { name: 'Resolved', done: true }, { name: "Won't fix", done: true }],
  lanes: ['Warnings', 'Info', 'Recommendations'],
  stageLabel: 'Triage', laneLabel: 'Severity',
  fields: [
    { name: 'Source', type: 'select', options: ['Nightly', 'Weekly review', 'Storage review', 'Network review', 'Security review'], onFace: true },
    { name: 'Area', type: 'select', options: ['Storage', 'Backups', 'Network', 'Security', 'Power', 'Containers', 'Monitoring'], onFace: true, colourMode: 'field' },
    { name: 'Last seen', type: 'date', onFace: true },
    { name: 'Times seen', type: 'number', onFace: true },
    { name: 'First seen', type: 'date' },
    { name: 'Report', type: 'url' },
  ],
});
const finding = (stage, lane, externalId, title, [source, area, first, last, times], extra = {}) => core.createCard('monitoring', fb.id, {
  title, stage, lane, externalId, index: 999,
  fields: { Source: source, Area: area, 'First seen': `2026-${first}`, 'Last seen': `2026-${last}`, 'Times seen': times, ...extra.fields },
  description: extra.description,
});
const d4 = finding('New', 'Warnings', 'STO-SMART-D4', 'Disk 4: reallocated sectors up from 8 to 24', ['Nightly', 'Storage', '12-11', '12-18', 6], {
  description: 'SMART attribute 5 (Reallocated_Sector_Ct) on disk 4 rose from 8 to 24 in a week. Pending sectors 0.\n\n**Suggested next step:** run an extended test, check the warranty date.',
  fields: { Report: 'https://reports.example.lan/nightly-2026-12-18.html' },
});
core.commentCard('ui', d4.id, 'Ordered a spare. Watching it until it arrives.');
finding('New', 'Warnings', 'BAK-PHOTOS-MISS', 'Backup job "photos" missed its last 2 runs', ['Nightly', 'Backups', '12-16', '12-18', 3]);
finding('Looking at it', 'Warnings', 'SEC-CERT-WIKI', 'Certificate for wiki.example.lan expires in 12 days', ['Nightly', 'Security', '12-14', '12-18', 5]);
finding('Waiting', 'Warnings', 'PWR-UPS-TEST', 'UPS battery self-test failed', ['Nightly', 'Power', '12-02', '12-18', 17]);
finding('Resolved', 'Warnings', 'STO-CACHE-85', 'Cache pool above 85% full', ['Nightly', 'Storage', '11-28', '12-03', 6]);
finding('New', 'Info', 'NET-FW-SW1', 'Firmware 4.2.1 available for the core switch', ['Network review', 'Network', '12-17', '12-18', 2]);
finding('New', 'Info', 'CTR-RESTARTS', '3 containers restarted overnight', ['Nightly', 'Containers', '12-18', '12-18', 1]);
finding('Resolved', 'Info', 'NET-DNS-P95', 'DNS lookups slow (p95 above 150 ms)', ['Nightly', 'Network', '12-05', '12-09', 5]);
finding("Won't fix", 'Info', 'CTR-OLD-IMG', 'Image for "notes" is 9 months old', ['Weekly review', 'Containers', '11-20', '12-18', 5]);
finding('New', 'Recommendations', 'REC-STO-POOL', 'Move the media share to its own pool', ['Storage review', 'Storage', '12-15', '12-15', 1]);
finding('New', 'Recommendations', 'REC-SEC-2FA', 'Turn on two-factor sign-in for the router admin account', ['Security review', 'Security', '12-10', '12-10', 1]);
finding('Looking at it', 'Recommendations', 'REC-LOG-RET', 'Keep logs for 30 days instead of 7', ['Weekly review', 'Monitoring', '12-12', '12-17', 2]);
finding('Waiting', 'Recommendations', 'REC-NET-DNS', 'Point the guest network at the local DNS resolver', ['Network review', 'Network', '12-08', '12-08', 1]);
finding("Won't fix", 'Recommendations', 'REC-NET-VLAN', 'Split smart-home devices onto their own network', ['Network review', 'Network', '11-01', '12-01', 3]);

// ---------- Presents (a board with a password) ----------
const gifts = core.createBoard(A, {
  name: 'Presents', purpose: 'Gift ideas (made up), kept behind a board password.',
  stages: ['Ideas', 'Bought', { name: 'Wrapped', done: true }], lanes: ['Sam', 'Alex'], laneLabel: 'For',
});
core.createCard(A, gifts.id, { title: 'Board game', lane: 'Sam' });
core.createCard(A, gifts.id, { title: 'Bike lights', stage: 'Bought', lane: 'Alex' });
core.setBoardPassword('ui', gifts.id, 'sleigh');

if (!core.loginState().setUp) core.setupLogin({ login: 'demo', password: 'demo-password' });
console.log(`demo-seed: 4 example boards with made-up cards created in ${dir}. Log in as demo / demo-password; Presents has the password "sleigh".`);
closeDb(db);
