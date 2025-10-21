const Database = require('better-sqlite3');
const db = new Database('ourapp.db');
try {
  const master = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get();
  console.log('sqlite_master sql:', master && master.sql);
  console.log('PRAGMA table_info(users):');
  const info = db.prepare('PRAGMA table_info(users)').all();
  console.table(info);
} catch (e) {
  console.error('ERROR', e);
} finally {
  db.close();
}
