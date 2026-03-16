const path = require("path");
const sqlite3 = require("sqlite3").verbose();

const DB_PATH = path.join(__dirname, "healthchat.db");

function openDb() {
  return new sqlite3.Database(DB_PATH);
}

function ensureRoleColumn(db) {
  db.run(
    "ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'patient'",
    (err) => {
      // Ignore error if column already exists
      if (err && !String(err.message).includes("duplicate column name")) {
        console.error("Error ensuring role column on users table:", err.message);
      }
    }
  );
}

function initDb() {
  const db = openDb();

  db.serialize(() => {
    db.run(
      `CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'patient',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      )`
    );

    ensureRoleColumn(db);

    db.run(
      `CREATE TABLE IF NOT EXISTS conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        message TEXT NOT NULL,
        reply TEXT NOT NULL,
        risk_level TEXT,
        category TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id)
      )`
    );
  });

  db.close();
}

function createUser(username, passwordHash, role = "patient") {
  const db = openDb();
  return new Promise((resolve, reject) => {
    const stmt = db.prepare(
      "INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)"
    );
    stmt.run(username, passwordHash, role, function (err) {
      if (err) {
        reject(err);
      } else {
        resolve({ id: this.lastID, username, role });
      }
    });
    stmt.finalize();
  }).finally(() => {
    db.close();
  });
}

function findUserByUsername(username) {
  const db = openDb();
  return new Promise((resolve, reject) => {
    db.get("SELECT * FROM users WHERE username = ?", [username], (err, row) => {
      if (err) {
        reject(err);
      } else {
        resolve(row || null);
      }
    });
  }).finally(() => {
    db.close();
  });
}

function findUserById(id) {
  const db = openDb();
  return new Promise((resolve, reject) => {
    db.get("SELECT * FROM users WHERE id = ?", [id], (err, row) => {
      if (err) {
        reject(err);
      } else {
        resolve(row || null);
      }
    });
  }).finally(() => {
    db.close();
  });
}

function saveConversation({ userId, message, reply, riskLevel, category }) {
  const db = openDb();
  return new Promise((resolve, reject) => {
    const stmt = db.prepare(
      "INSERT INTO conversations (user_id, message, reply, risk_level, category) VALUES (?, ?, ?, ?, ?)"
    );
    stmt.run(userId || null, message, reply, riskLevel, category, function (err) {
      if (err) {
        reject(err);
      } else {
        resolve(this.lastID);
      }
    });
    stmt.finalize();
  }).finally(() => {
    db.close();
  });
}

function getConversationsForUser(userId, limit = 20) {
  const db = openDb();
  return new Promise((resolve, reject) => {
    db.all(
      "SELECT id, message, reply, risk_level, category, created_at FROM conversations WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
      [userId, limit],
      (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows || []);
        }
      }
    );
  }).finally(() => {
    db.close();
  });
}

function getAllConversations(limit = 200) {
  const db = openDb();
  return new Promise((resolve, reject) => {
    db.all(
      "SELECT id, message, reply, risk_level, category, created_at FROM conversations ORDER BY created_at DESC, id DESC LIMIT ?",
      [limit],
      (err, rows) => {
        if (err) {
          reject(err);
        } else {
          resolve(rows || []);
        }
      }
    );
  }).finally(() => {
    db.close();
  });
}

module.exports = {
  initDb,
  createUser,
  findUserByUsername,
  findUserById,
  saveConversation,
  getConversationsForUser,
  getAllConversations,
};

