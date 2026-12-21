// Seeds a demo database with example boards and cards. Everything is made up: titles, places, issues, hosts and findings;
// the pictures are public-domain photos in public/demo (see CREDITS.md there).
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

// Pictures: public-domain (CC0) photos in public/demo (credits in public/demo/CREDITS.md), served by Ema itself. An image field holds a web address, so the
// seed needs the address the demo will run at (PORT, as npm run demo uses; or EMA_DEMO_URL).
const BASE = (process.env.EMA_DEMO_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
const pic = (name) => `${BASE}/demo/${name}.jpg`;

// ---------- Trip planning (the everyday example: pictures, lanes, checklists, a required field; medium cards) ----------
const trips = core.createBoard(A, {
  name: 'Trip planning',
  purpose: 'Three trips in the making: ideas, plans, bookings and what to pack. An assistant drafts ideas; we book them.',
  rules: '**One card per thing** to see, eat, stay at or travel by. The lane is the trip.\n'
    + '- Put new suggestions in **Ideas**, with a Type and a line of Notes on why.\n'
    + '- Never move a card into **Booked**: only people book.\n'
    + '- Costs are per person, in the local currency.',
  stages: ['Ideas', 'Planned', 'Booked', { name: 'Done', done: true }, { name: 'Skipped', done: true }],
  lanes: ['City weekend', 'Highlands road trip', 'Spring in the mountains'],
  stageLabel: 'Status', laneLabel: 'Trip', cardSize: 'medium',
  fields: [
    { name: 'Type', type: 'select', options: ['Stay', 'Food', 'Activity', 'Transport'], onFace: true, required: true, colourMode: 'option' },
    { name: 'Photo', type: 'image', onFace: true },
    { name: 'Date', type: 'date', onFace: true },
    { name: 'Cost', type: 'number', onFace: true },
    { name: 'Paid', type: 'checkbox', onFace: true },
    { name: 'Packing', type: 'checklist', onFace: true },
    { name: 'Notes', type: 'longtext', onFace: true },
    { name: 'Booking link', type: 'url' },
    { name: 'Suggested by', type: 'text' },
  ],
});
const trip = (lane, stage, title, f, extra = {}) => core.createCard(extra.actor ?? A, trips.id, { title, lane, stage, index: 999, fields: f, description: extra.description });
const cw = 'City weekend', hr = 'Highlands road trip', sm = 'Spring in the mountains';
trip(cw, 'Ideas', 'Ride the old hill tram', { Type: 'Activity', Photo: pic('tram'), Cost: 3,
  Notes: 'Rattles up the steepest streets in the old town. Go **early**: by ten it is standing room only.', 'Suggested by': 'Assistant' }, { actor: 'trip-planner' });
trip(cw, 'Ideas', 'Castle on the hill', { Type: 'Activity', Cost: 12,
  Notes: 'Half a day out by train. Gardens, towers and a view to the sea on a clear day.', 'Suggested by': 'Assistant' }, { actor: 'trip-planner' });
trip(cw, 'Planned', 'Dumpling soup by the harbour', { Type: 'Food', Photo: pic('dumplings'), Date: '2027-03-13', Cost: 35,
  Notes: 'Small place with six tables. No bookings: turn up before seven.' });
trip(cw, 'Booked', 'Guesthouse in the old quarter', { Type: 'Stay', Date: '2027-03-12', Cost: 240, Paid: true,
  'Booking link': 'https://bookings.example.com/stay/48213', Notes: 'Two nights, roof terrace, breakfast included.' },
  { description: 'Check-in from 3pm. The key box code comes by message on the day.' });
trip(cw, 'Booked', 'Flights out and back', { Type: 'Transport', Date: '2027-03-12', Cost: 180, Paid: true,
  Packing: [{ text: 'Passports', done: true }, { text: 'Adapter plugs', done: false }, 'Light rain jacket'] });
trip(hr, 'Ideas', 'Wild swim at the loch', { Type: 'Activity', Photo: pic('loch'), Notes: 'Cold. Very cold. Bring a flask.' });
trip(hr, 'Planned', 'Hire car for five days', { Type: 'Transport', Photo: pic('road'), Date: '2027-06-01', Cost: 310,
  Packing: ['Driving licence', 'Phone mount', 'Snacks for the long stretch'] });
trip(hr, 'Planned', 'Bothy night on the coast path', { Type: 'Stay', Date: '2027-06-03', Cost: 0,
  Packing: [{ text: 'Sleeping bag', done: true }, 'Stove and gas', 'Midge net', 'Head torch'] });
trip(hr, 'Skipped', 'Island ferry day trip', { Type: 'Transport', Notes: 'Ferry timetable does not fit the week.' });
trip(sm, 'Ideas', 'Temple gardens at blossom time', { Type: 'Activity', Photo: pic('temple'),
  Notes: 'Blossom usually peaks in the first week of April. Weekday mornings are quietest.', 'Suggested by': 'Assistant' }, { actor: 'trip-planner' });
trip(sm, 'Ideas', 'Scenic railway over the pass', { Type: 'Transport', Photo: pic('viaduct'), Cost: 60, 'Suggested by': 'Assistant' }, { actor: 'trip-planner' });
trip(sm, 'Planned', 'Noodle bar near the station', { Type: 'Food', Photo: pic('soup'), Cost: 15 });
trip(sm, 'Done', 'Pick the dates', { Type: 'Activity', Notes: 'First two weeks of April.' });

// ---------- Issues: web app (the technical example: an agent files cards, external ids, show more) ----------
const issues = core.createBoard(A, {
  name: 'Issues: web app',
  purpose: 'Bugs, features and chores for a made-up web app. A CI agent files test failures here; people triage and build.',
  rules: '**External id = the issue key** (WEB-123). Re-send to update a card, never make a second one.\n'
    + '- CI failures: Kind bug, Component from the failing suite, Priority P2; P1 and the Expedite lane if main is red.\n'
    + '- Put the failing test and a link to the run in Details.\n'
    + '- Never close a card: people move cards to Done.',
  stages: ['Backlog', { name: 'In progress', colour: 1 }, { name: 'In review', colour: 3 }, { name: 'Done', done: true, colour: 2 }, { name: "Won't do", done: true }],
  lanes: ['Expedite', 'Normal'], laneLabel: 'Swimlane',
  fields: [
    { name: 'Priority', type: 'select', options: ['P1', 'P2', 'P3'], onFace: true, required: true, colourMode: 'option' },
    { name: 'Kind', type: 'multiselect', options: ['bug', 'feature', 'chore'], onFace: true, colourMode: 'option' },
    { name: 'Component', type: 'select', options: ['API', 'Web', 'Auth', 'Billing'], onFace: true, colourMode: 'field' },
    { name: 'Estimate', type: 'number', onFace: true },
    { name: 'Due', type: 'date', onFace: true },
    { name: 'Acceptance', type: 'checklist', onFace: true },
    { name: 'PR', type: 'url' },
    { name: 'Details', type: 'longtext' },
  ],
});
const issue = (lane, stage, key, title, f, extra = {}) => core.createCard(extra.actor ?? A, issues.id, {
  title, lane, stage, externalId: key, index: 999, fields: f, description: extra.description });
const ci = { actor: 'ci-agent' };
const red = issue('Expedite', 'In progress', 'WEB-231', 'Checkout fails when the basket has more than 50 items', { Priority: 'P1', Kind: ['bug'], Component: 'Billing', Estimate: 2, Due: '2026-12-22',
  Details: 'Failing test: `checkout.spec › large basket`. Seen in run 1184 on main.', PR: 'https://git.example.com/web/pull/912' }, ci);
core.commentCard('ci-agent', red.id, 'Still failing in run 1190.');
core.commentCard('ui', red.id, 'Found it: the basket total overflows a 16-bit counter. Fix in review soon.');
issue('Expedite', 'Backlog', 'WEB-233', 'Password reset emails arrive twice', { Priority: 'P1', Kind: ['bug'], Component: 'Auth' }, ci);
issue('Normal', 'Backlog', 'WEB-198', 'Dark mode for the settings pages', { Priority: 'P3', Kind: ['feature'], Component: 'Web', Estimate: 5,
  Acceptance: ['Follows the system setting', 'Toggle in the account menu', 'Charts readable in both'] });
issue('Normal', 'Backlog', 'WEB-205', 'Flaky test: search results order', { Priority: 'P2', Kind: ['bug', 'chore'], Component: 'API',
  Details: '`search.spec › sorts by date` failed 3 times in the last 20 runs.' }, ci);
issue('Normal', 'Backlog', 'WEB-210', 'Upgrade the database driver', { Priority: 'P3', Kind: ['chore'], Component: 'API', Estimate: 1 });
issue('Normal', 'In progress', 'WEB-187', 'Export invoices as CSV', { Priority: 'P2', Kind: ['feature'], Component: 'Billing', Estimate: 3, Due: '2027-01-15',
  Acceptance: [{ text: 'One row per invoice line', done: true }, { text: 'Dates in ISO format', done: true }, 'Totals match the PDF', 'Works for 10k invoices'] });
issue('Normal', 'In review', 'WEB-176', 'Rate-limit the login endpoint', { Priority: 'P2', Kind: ['feature'], Component: 'Auth', Estimate: 2,
  PR: 'https://git.example.com/web/pull/901', Acceptance: [{ text: '10 tries a minute per address', done: true }, { text: 'Clear error message', done: true }] });
issue('Normal', "Won't do", 'WEB-150', 'Support a very old browser', { Priority: 'P3', Kind: ['feature'], Component: 'Web' });
const stale = issue('Normal', 'Done', 'WEB-101', 'Remove the old signup page', { Priority: 'P3', Kind: ['chore'], Component: 'Web' });
core.archiveCard(A, stale.id);
// enough done issues to show "show more"
const verbs = ['Fix', 'Tidy', 'Speed up', 'Document', 'Test', 'Log'];
const things = ['the profile form', 'search paging', 'invoice emails', 'session expiry', 'the health check', 'image uploads', 'the audit log', 'error pages'];
const comps = ['API', 'Web', 'Auth', 'Billing'];
for (let i = 0; i < 30; i++) {
  issue('Normal', 'Done', `WEB-${110 + i}`, `${verbs[i % verbs.length]} ${things[(i * 3) % things.length]}`,
    { Priority: ['P2', 'P3'][i % 2], Kind: [['bug', 'feature', 'chore'][i % 3]], Component: comps[i % 4], Estimate: (i % 5) + 1 });
}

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
console.log(`demo-seed: 5 example boards with made-up cards created in ${dir}. Log in as demo / demo-password; Presents has the password "sleigh".`);
closeDb(db);
