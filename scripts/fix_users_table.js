const Database = require('better-sqlite3');
const db = new Database('ourapp.db');
try {
  const info = db.prepare("PRAGMA table_info(users)").all();
  console.log('Current users table info:', info);
  const needsFix = !info.length || info.some(col => (col.name === 'password' && col.type.toUpperCase() !== 'TEXT')) || info.some(col => col.name === 'id' && col.pk !== 1);
  if (!needsFix) {
    console.log('No repair necessary.');
    process.exit(0);
  }

  console.log('Repairing users table schema...');
  const tx = db.transaction(() => {
    // create new table with correct schema
    db.prepare(`CREATE TABLE IF NOT EXISTS users_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL
    )`).run();

    // copy data, casting password to TEXT in case it was stored as INTEGER
    db.prepare(`INSERT OR IGNORE INTO users_new(username,password)
      SELECT username, CAST(password AS TEXT) FROM users`).run();

    // drop old table
    db.prepare(`DROP TABLE users`).run();

    // rename to users
    db.prepare(`ALTER TABLE users_new RENAME TO users`).run();
  });

  tx();
  console.log('Repair complete. New schema:');
  console.table(db.prepare('PRAGMA table_info(users)').all());
} catch (e) {
  console.error('ERROR during repair:', e);
  process.exit(1);
} finally {
  db.close();
}
