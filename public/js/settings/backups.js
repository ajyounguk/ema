// Backup & restore: the whole app in one file, made daily and on demand. And everything as JSON, for use elsewhere.
import { $, api, esc, toast, fail, when, dialog, download, upload, pickFile, inBackup } from '../util.js';
import { panel, action, withPassword } from './parts.js';

const WHY = { daily: () => 'Daily', manual: () => 'Made by you', upgrade: (b) => `Before upgrading to ${b.version}`, restore: () => 'Before a restore' };
const size = (bytes) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

export async function renderBackups(main, { redraw }) {
  const { backups, failed, keepDaily } = await api('GET', 'backups');
  const row = (b) => `<li data-name="${esc(b.name)}"><span class="what"><b>${when(b.madeAt)}</b>${esc(WHY[b.kind](b))}</span>
    <span class="size">${b.problem ? esc(b.problem) : `${inBackup(b)} · ${size(b.size)}`}</span>
    <span class="acts"><button class="btn small" data-act="download">Download</button>${b.problem ? '' : '<button class="btn small" data-act="restore">Restore</button>'}<button class="btn small danger" data-act="delete">Delete</button></span></li>`;
  main.innerHTML = `${panel('Backups', 'A backup is everything in Ema in one file: every board, your login and access tokens. Ema makes one every day, and one before an upgrade that changes the database.',
    `${failed ? `<div class="banner bad" role="alert">The daily backup failed on ${when(failed.at)}: ${esc(failed.message)}. Ema keeps trying.</div>` : ''}
    ${action('<button class="btn primary" id="back-up">Back up now</button>', 'Worth doing before a big change.')}
    <ul class="items backups">${backups.map(row).join('') || '<li class="muted">No backups yet.</li>'}</ul>
    <p class="help">Ema keeps the last ${keepDaily} daily backups. The others stay until you delete them.</p>`)}
    ${panel('Keep a copy somewhere else', 'These backups are in the same folder as Ema’s data, so they won’t help if that disk fails. Download one now and then and keep it on another device. Keep it private: anyone who opens it can read every board, locked ones too.', '')}
    ${panel('Restore from a file', '', action('<button class="btn" id="restore-file">Choose a file</button>', 'A backup you downloaded, from this Ema or another one. You’ll see what’s in it before anything changes.'))}
    ${panel('Export as JSON', 'Every board and card in one readable file, to use in something else. It leaves out your login and access tokens, and Ema can’t load it back in: that’s what backups are for. Keep it private too: locked boards are in it.',
      action('<button class="btn" id="export">Export everything</button>', 'Archived boards and cards too, with comments.'))}`;

  $('#back-up', main).onclick = async (e) => {
    e.target.disabled = true;
    try { await api('POST', 'backups'); toast('Backed up'); } catch (err) { fail(err); }
    redraw();
  };
  $('.backups', main).onclick = async (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (!act) return;
    const b = backups.find((x) => x.name === e.target.closest('li').dataset.name);
    if (act === 'download') {
      withPassword({ title: 'Download this backup?', ok: 'Download', body: `${contents(b)}<p>Anyone who opens the file can read every board, locked ones too.</p>` },
        (password) => download(`backups/${b.name}/download`, { password }, b.name));
    }
    if (act === 'restore') restore(b, `backups/${b.name}/restore`);
    if (act === 'delete' && await dialog({ title: 'Delete this backup?', body: contents(b), ok: 'Delete', danger: true })) {
      try { await api('DELETE', `backups/${b.name}`); toast('Backup deleted'); } catch (err) { fail(err); }
      redraw();
    }
  };
  $('#restore-file', main).onclick = async (e) => {
    const file = await pickFile();
    if (!file) return;
    e.target.disabled = true;
    try { const up = await upload('uploads', file); restore(up, `uploads/${up.id}/restore`); } catch (err) { fail(err); }
    e.target.disabled = false;
  };
  $('#export', main).onclick = () => withPassword({ title: 'Export everything?', ok: 'Export', body: '<p>Anyone who opens the file can read every board, locked ones too.</p>' },
    (password) => download('export', { password }, 'ema-export.json'));
}

const contents = (b) => `<div class="inside"><b>${b.madeAt ? when(b.madeAt) : `Last change ${when(b.lastChange)}`}</b>${b.problem ? esc(b.problem) : inBackup(b)}</div>`;

function restore(b, url) {
  return withPassword({
    title: 'Restore this backup?', ok: 'Restore', danger: true,
    body: `${contents(b)}<p>All of Ema goes back to how it was then: every board, your login and access tokens. Ema backs up how things are now first, so you can change your mind.</p>
      <p>You’ll be logged out: log in with the password you had then. Any access token you’ve deleted since will work again, so check those afterwards.</p>`,
  }, async (password) => {
    await api('POST', url, { password });
    dispatchEvent(new CustomEvent('ema:logged-out', { detail: 'The backup is restored. Log in with the name and password you had then.' }));
  });
}
