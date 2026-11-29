const fs = require('fs');
const path = require('path');
const sqlite3 = require('sqlite3').verbose();
require('dotenv').config();

const dbPath = process.env.DB_PATH || path.join(__dirname, 'techstore.db');
const schemaPath = path.join(__dirname, 'schema.sql');

function initializeDatabase() {
  return new Promise((resolve, reject) => {
    const schema = fs.readFileSync(schemaPath, 'utf-8');
    const db = new sqlite3.Database(dbPath, (err) => {
      if (err) return reject(err);
      db.exec(schema, (execErr) => {
        if (execErr) {
          db.close();
          return reject(execErr);
        }
        db.close((closeErr) => {
          if (closeErr) return reject(closeErr);
          resolve(dbPath);
        });
      });
    });
  });
}

if (require.main === module) {
  initializeDatabase()
    .then((p) => console.log('Базу даних успішно ініціалізовано:', p))
    .catch((err) => {
      console.error('Помилка ініціалізації бази даних:', err);
      process.exit(1);
    });
}

module.exports = { initializeDatabase, dbPath };
