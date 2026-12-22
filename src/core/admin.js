// The app as a whole: who may look after it (the admin), and what a restore needs to know and to note.
import { CoreError, DEFAULT_USER } from './rules.js';
import { who, checkUi } from './checks.js';

export function adminApi({ db, tx, log }) {
  const api = {
    isAdmin(userId) {
      return !!db.prepare('SELECT 1 FROM user WHERE id = ? AND admin = 1 AND disabled_at IS NULL').get(Number(userId));
    },
    // The one check behind backups, restoring and exporting everything. A board's password doesn't stop the admin here:
    // the web layer asks for their login password instead.
    checkAdmin(actor) {
      checkUi(actor, 'backups are');
      if (!api.isAdmin(who(actor).userId)) throw new CoreError('forbidden', 'only the admin can do that');
    },

    hasBoards() { return !!db.prepare('SELECT 1 FROM board LIMIT 1').get(); },
    // Nothing here yet, not even a login: the only time a backup can be restored without logging in.
    isNew() { return !api.hasBoards() && !db.prepare('SELECT 1 FROM user WHERE login IS NOT NULL LIMIT 1').get(); },

    // For a database that has just come from a backup: its logins are old ones, so every browser logs in again.
    noteRestored(madeAt) {
      tx(() => {
        db.prepare('DELETE FROM session').run();
        log({ client: 'ui', userId: DEFAULT_USER }, 'app.restored', { detail: { madeAt } });
      })();
    },
  };
  return api;
}
